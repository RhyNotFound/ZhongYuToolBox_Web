/**
 * 本地 AI 笔记助手（应用内轮询版）。
 *
 * 协议：
 *   /ds [1-256] 问题……          → 待处理（兼容旧版 /DS、/DeepSeek）
 *   /ds [1-256] del             → 删除会话
 *   /money                      → 余额与 token 用量
 *   /math y=x^2                 → 函数图像
 *   Processing /ds ...          → 已取走，正在处理
 *   Processed /ds ...           → 已生成回答
 *   Failed /ds ...              → 失败，需人工处理
 *
 * 提问笔记使用图片/PDF 笔记；回答会渲染为图片页并新建一条图片笔记。
 * 定时器只在应用打开期间运行；所有数据都走当前登录账号的官方接口。
 */
import { reactive, ref } from 'vue'
import {
  createFolder,
  getAllNoteNodes,
  getNoteResources,
  getNotesByParentId,
  moveNotesToFolder,
  moveNotesToRecycleBin,
  renameNote,
  type NoteItem
} from '@/api/note'
import { generateCustomFileId, uploadPdfAsNote } from '@/api/pdfNote'
import {
  fetchAccountBalance,
  requestAiAnswer,
  requestAiCompletion,
  type AiUsage,
  type ChatHistoryMessage
} from '@/utils/aiClient'
import { renderAnswerImages } from '@/utils/answerCanvas'
import { renderFunctionPlot } from '@/utils/functionPlot'
import {
  FAILED_PREFIX,
  PROCESSING_PREFIX,
  READ_PREFIX,
  buildAnswerTitle,
  isPendingCommandTitle,
  isProcessingTitle,
  parseCommand,
  withStatusPrefix
} from '@/utils/noteAssistant'
import { resourceFetchUrl } from '@/utils/proxy'
import { formatError } from '@/utils/errorText'
import { NOTE_CANVAS } from '@/utils/noteCanvas'
import type { PdfPageImage } from '@/utils/pdf'


export interface NoteAssistantConfig {
  enabled: boolean
  folderId: string
  folderName: string
  intervalSec: number
  apiUrl: string
  apiKey: string
  model: string
  vision: boolean
  systemPrompt: string
}

const CONFIG_KEY = 'aoki-note-assistant-v1'
const STATE_KEY = 'aoki-note-assistant-state-v1'
const CONVERSATION_KEY = 'aoki-note-assistant-conversations-v1'
const USAGE_KEY = 'aoki-note-assistant-usage-v1'
const OSS_BASE = 'http://friday-note.oss-cn-hangzhou.aliyuncs.com/'
const IMG_EXT_RE = /\.(jpg|jpeg|png|webp|gif|bmp)$/i
const MAX_QUESTION_IMAGES = 6
const MAX_HISTORY_MESSAGES = 12

interface ConversationRecord {
  messages: ChatHistoryMessage[]
  updatedAt: number
}

interface UsageTotals {
  requests: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export const DEFAULT_ASSISTANT_CONFIG: Readonly<NoteAssistantConfig> = Object.freeze({
  enabled: false,
  folderId: '',
  folderName: 'DeepSeek',
  intervalSec: 30,
  apiUrl: '',
  apiKey: '',
  model: '',
  vision: true,
  systemPrompt: ''
})

export const assistantConfig = reactive<NoteAssistantConfig>({ ...DEFAULT_ASSISTANT_CONFIG })

export interface AssistantLogEntry {
  time: string
  level: 'info' | 'success' | 'error'
  message: string
}

export const assistantStatus = reactive({
  running: false,
  polling: false,
  lastPollAt: '',
  lastError: '',
  processingTitle: '',
  queueCount: 0,
  processingCount: 0,
  checks: 0
})

export const assistantLogs = ref<AssistantLogEntry[]>([])

const LOG_KEY = 'aoki-note-assistant-logs-v1'

function loadLogs() {
  try {
    const raw = localStorage.getItem(LOG_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) assistantLogs.value = parsed.slice(0, 80)
  } catch {
    /* 忽略损坏日志 */
  }
}

function saveLogs() {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(assistantLogs.value.slice(0, 80)))
  } catch {
    /* 忽略存储失败 */
  }
}

loadLogs()

interface ProcessedEntry {
  status: 'answered' | 'failed'
  answerFileId?: string
  folderId?: string
  title: string
  at: number
}

let processed: Record<string, ProcessedEntry> = loadProcessed()

function log(level: AssistantLogEntry['level'], message: string) {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  assistantLogs.value = [{ time, level, message }, ...assistantLogs.value].slice(0, 80)
  if (level === 'error') assistantStatus.lastError = message
  assistantStatus.lastPollAt = time
  saveLogs()
}

function loadProcessed(): Record<string, ProcessedEntry> {
  try {
    const raw = localStorage.getItem(STATE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function saveProcessed() {
  try {
    const entries = Object.entries(processed)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 200)
    processed = Object.fromEntries(entries)
    localStorage.setItem(STATE_KEY, JSON.stringify(processed))
  } catch {
    /* 本地状态写入失败不影响已生成笔记。 */
  }
}

function loadConversations(): Record<string, ConversationRecord> {
  try {
    const raw = localStorage.getItem(CONVERSATION_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

let conversations: Record<string, ConversationRecord> = loadConversations()

function saveConversations() {
  try {
    localStorage.setItem(CONVERSATION_KEY, JSON.stringify(conversations))
  } catch {
    /* 忽略 */
  }
}

function conversationHistory(id: number): ChatHistoryMessage[] {
  return (conversations[String(id)]?.messages || []).slice(-MAX_HISTORY_MESSAGES)
}

function appendConversation(id: number, question: string, answer: string) {
  const key = String(id)
  const record = conversations[key] || { messages: [], updatedAt: 0 }
  record.messages.push({ role: 'user', content: question || '（图片提问）' })
  record.messages.push({ role: 'assistant', content: answer })
  record.messages = record.messages.slice(-MAX_HISTORY_MESSAGES)
  record.updatedAt = Date.now()
  conversations[key] = record
  saveConversations()
}

function dropConversation(id: number) {
  delete conversations[String(id)]
  saveConversations()
}

function loadUsage(): UsageTotals {
  try {
    const raw = localStorage.getItem(USAGE_KEY)
    if (!raw) throw new Error('empty')
    const parsed = JSON.parse(raw)
    return {
      requests: Number(parsed.requests) || 0,
      promptTokens: Number(parsed.promptTokens) || 0,
      completionTokens: Number(parsed.completionTokens) || 0,
      totalTokens: Number(parsed.totalTokens) || 0
    }
  } catch {
    return { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  }
}

let usageTotals: UsageTotals = loadUsage()

function addUsage(usage: AiUsage | null) {
  if (!usage) return
  usageTotals.requests += 1
  usageTotals.promptTokens += usage.promptTokens
  usageTotals.completionTokens += usage.completionTokens
  usageTotals.totalTokens += usage.totalTokens
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(usageTotals))
  } catch {
    /* 忽略 */
  }
}

function formatNumber(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString('zh-CN')
}

async function ensureConversationFolder(rootId: string, conversationId: number): Promise<string> {
  const name = String(conversationId)
  const children = await getNotesByParentId(rootId)
  const existing = children.find(item => item.type === 0 && String(item.fileName || '').trim() === name)
  if (existing) return existing.fileId
  const created = await createFolder(rootId, name)
  return created.fileId
}

/** 收集提问笔记的真实页面图（不含模板 screenshot 占位图），用于“提问页在前、回答页在后”。 */
async function collectQuestionPageBlobs(fileId: string): Promise<Blob[]> {
  const resources = await getNoteResources(fileId)
  const images = resources
    .filter(item => /\/res\/image\//i.test(item.ossImageUrl || ''))
    .sort((a, b) => a.pageIndex - b.pageIndex)
    .slice(0, MAX_QUESTION_IMAGES)
  const blobs: Blob[] = []
  for (const item of images) {
    const url = item.ossImageUrl.startsWith('http') ? item.ossImageUrl : OSS_BASE + item.ossImageUrl
    const response = await fetch(resourceFetchUrl(url))
    if (!response.ok) continue
    const blob = await response.blob()
    blobs.push(await toWebp(blob, NOTE_CANVAS.width, NOTE_CANVAS.height))
  }
  return blobs
}

async function toWebp(blob: Blob, targetWidth?: number, targetHeight?: number): Promise<Blob> {
  if (blob.type === 'image/webp' && !targetWidth && !targetHeight) return blob
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return blob
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = targetWidth || bitmap.width
    canvas.height = targetHeight || bitmap.height
    const context = canvas.getContext('2d')
    if (!context) return blob
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    if (targetWidth && targetHeight) {
      // 提问页与回答页统一为笔记画布比例，避免混合页面出现白边。
      const scale = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height)
      const drawWidth = bitmap.width * scale
      const drawHeight = bitmap.height * scale
      context.drawImage(bitmap, (canvas.width - drawWidth) / 2, (canvas.height - drawHeight) / 2, drawWidth, drawHeight)
    } else {
      context.drawImage(bitmap, 0, 0)
    }
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('页面图转换失败')), 'image/webp', 0.92)
    })
  } finally {
    bitmap.close()
  }
}

/** 检查并在必要时刷新/重新登录学校会话。 */
async function ensureSession(): Promise<boolean> {
  if (!localStorage.getItem('token')) return false
  const expire = Number(localStorage.getItem('tokenExpire') || '0')
  if (expire && expire - Date.now() > 120000) return true
  try {
    const { useAuthStore } = await import('@/stores/auth')
    const auth = useAuthStore()
    if (await auth.doRefresh()) return true
    try {
      await auth.autoRelogin()
      return true
    } catch {
      return false
    }
  } catch {
    return false
  }
}

function isAuthError(error: unknown): boolean {
  const message = formatError(error)
  if (/AI 接口/.test(message)) return false
  return /身份失效|登录已过期|重新登录|未登录|401|unauthorized/i.test(message)
}

function isThrottleError(error: unknown): boolean {
  return /Throttling|rate limit|限流|429/i.test(formatError(error))
}

/** 校验回答笔记确实在目标文件夹中，且有资源页面。 */
async function answerIsVisible(folderId: string, answerFileId: string | undefined): Promise<boolean> {
  if (!answerFileId) return false
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const nodes = await getNotesByParentId(folderId)
      const answer = nodes.find(item => item.fileId === answerFileId)
      if (answer) {
        const resources = await getNoteResources(answerFileId)
        if (resources.length) return true
      } else {
        // 某些服务端会忽略 AddOrUpdate 的 parentId，把新笔记放到根目录。
        // 若能在全部笔记中找到它，显式移动到提问文件夹后再校验。
        const all = await getAllNoteNodes()
        const misplaced = all.find(item => item.fileId === answerFileId)
        if (misplaced && String(misplaced.parentId || '0') !== folderId) {
          await moveNotesToFolder([answerFileId], folderId)
        }
      }
    } catch (error) {
      if (isThrottleError(error)) throw error
      /* 列表可能短暂不可用，重试 */
    }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  return false
}

export function loadAssistantConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (!raw) return
    const saved = JSON.parse(raw)
    if (!saved || typeof saved !== 'object') return
    const defaults = DEFAULT_ASSISTANT_CONFIG
    assistantConfig.enabled = saved.enabled === true
    assistantConfig.folderId = typeof saved.folderId === 'string' ? saved.folderId : defaults.folderId
    assistantConfig.folderName = typeof saved.folderName === 'string' && saved.folderName.trim() ? saved.folderName.trim() : defaults.folderName
    assistantConfig.intervalSec = Math.min(300, Math.max(10, Number(saved.intervalSec) || defaults.intervalSec))
    assistantConfig.apiUrl = typeof saved.apiUrl === 'string' ? saved.apiUrl : ''
    assistantConfig.apiKey = typeof saved.apiKey === 'string' ? saved.apiKey : ''
    assistantConfig.model = typeof saved.model === 'string' ? saved.model : ''
    assistantConfig.vision = saved.vision !== false
    assistantConfig.systemPrompt = typeof saved.systemPrompt === 'string' ? saved.systemPrompt : ''
  } catch {
    /* 使用默认配置。 */
  }
}

export function saveAssistantConfig(restart = true) {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({ ...assistantConfig }))
  } catch {
    /* 本机存储不可用时仅在当前会话生效。 */
  }
  if (restart) restartNoteAssistant()
}

async function findFolderId(): Promise<string> {
  if (assistantConfig.folderId.trim()) return assistantConfig.folderId.trim()
  const root = await getNotesByParentId('0')
  const folder = root.find(item => item.type === 0 && String(item.fileName || '').trim() === assistantConfig.folderName.trim())
  if (!folder) throw new Error('未找到文件夹“' + assistantConfig.folderName + '”，请先在云笔记中创建该文件夹')
  assistantConfig.folderId = folder.fileId
  saveAssistantConfig(false)
  log('info', '已绑定文件夹：' + assistantConfig.folderName)
  return folder.fileId
}

function isImageResource(item: { ossImageUrl: string }): boolean {
  return IMG_EXT_RE.test(item.ossImageUrl || '')
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取题目图片失败'))
    reader.readAsDataURL(blob)
  })
}

async function downscaleImage(blob: Blob): Promise<string> {
  if (typeof createImageBitmap !== 'function') return await blobToDataUrl(blob)
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return await blobToDataUrl(blob)
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const output = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86))
    return output ? await blobToDataUrl(output) : await blobToDataUrl(blob)
  } finally {
    bitmap.close()
  }
}

async function collectQuestionImages(fileId: string): Promise<string[]> {
  if (!assistantConfig.vision) return []
  const resources = await getNoteResources(fileId)
  // screenshot.png 是模板占位图；优先发送 res/image 的真实页面图。
  const pageImages = resources.filter(item => /\/res\/image\//i.test(item.ossImageUrl || ''))
  const source = pageImages.length ? pageImages : resources.filter(isImageResource)
  const images = source
    .sort((a, b) => (a.resourceType === 2 ? 0 : 1) - (b.resourceType === 2 ? 0 : 1) || a.pageIndex - b.pageIndex)
    .slice(0, MAX_QUESTION_IMAGES)
  const result: string[] = []
  for (const item of images) {
    const url = item.ossImageUrl.startsWith('http') ? item.ossImageUrl : OSS_BASE + item.ossImageUrl
    const response = await fetch(resourceFetchUrl(url))
    if (!response.ok) throw new Error('读取题目图片失败：HTTP ' + response.status)
    result.push(await downscaleImage(await response.blob()))
  }
  return result
}

async function refreshNote(folderId: string, fileId: string): Promise<NoteItem | null> {
  const list = await getNotesByParentId(folderId)
  return list.find(item => item.fileId === fileId) || null
}

async function renameTo(folderId: string, fileId: string, title: string): Promise<void> {
  const fresh = await refreshNote(folderId, fileId)
  if (!fresh) throw new Error('笔记已不存在或已移动')
  await renameNote(fresh, title)
}

async function restoreTitle(folderId: string, fileId: string, title: string): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await renameTo(folderId, fileId, title)
      return true
    } catch {
      await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)))
    }
  }
  log('error', '恢复原题名失败，请手动把 Processing 改回 /ds ...')
  return false
}

async function uploadGeneratedPages(folderId: string, title: string, pages: PdfPageImage[]): Promise<string> {
  const answerFileId = generateCustomFileId()
  await uploadPdfAsNote({
    images: pages,
    noteName: title,
    parentId: folderId,
    fileId: answerFileId,
    replaceThumbnail: true
  })
  if (!(await answerIsVisible(folderId, answerFileId))) {
    throw new Error('回答笔记校验失败：目标文件夹中没有找到刚创建的回答，未标记完成')
  }
  return answerFileId
}

async function collectFolderTree(folderId: string, output: string[]): Promise<void> {
  const nodes = await getNotesByParentId(folderId)
  for (const node of nodes) {
    output.push(node.fileId)
    if (node.type === 0) await collectFolderTree(node.fileId, output)
  }
}

async function processDelete(rootId: string, note: NoteItem, conversationId: number): Promise<void> {
  const originalTitle = String(note.fileName || '')
  const rootNotes = await getNotesByParentId(rootId)
  const related = rootNotes.filter(item => {
    const parsed = parseCommand(String(item.fileName || ''))
    return !!parsed && (parsed.type === 'question' || parsed.type === 'delete') && parsed.conversationId === conversationId
  })
  const ids = new Set<string>([note.fileId, ...related.map(item => item.fileId)])
  const folder = rootNotes.find(item => item.type === 0 && String(item.fileName || '').trim() === String(conversationId))
  if (folder) {
    const tree: string[] = []
    await collectFolderTree(folder.fileId, tree)
    ids.add(folder.fileId)
    for (const id of tree) ids.add(id)
  }
  await moveNotesToRecycleBin([...ids])
  dropConversation(conversationId)
  log('success', '已删除会话 ' + conversationId + ' 及相关提问/回答：' + originalTitle)
}

async function processMoney(rootId: string, note: NoteItem): Promise<void> {
  const originalTitle = String(note.fileName || '')
  let balanceText = '当前接口未提供余额查询，只能显示本机累计用量。'
  try {
    const balances = await fetchAccountBalance({
      apiUrl: assistantConfig.apiUrl,
      apiKey: assistantConfig.apiKey,
      model: assistantConfig.model,
      systemPrompt: assistantConfig.systemPrompt,
      vision: assistantConfig.vision
    })
    if (balances.length) {
      balanceText = balances
        .map(item => `余额：${item.total} ${item.currency}（赠金 ${item.granted}，充值 ${item.toppedUp}）`)
        .join('\n')
    }
  } catch (error) {
    balanceText = '余额查询失败：' + formatError(error)
  }
  const text = [
    'DeepSeek 账户信息',
    balanceText,
    '',
    '本机累计 Token 用量',
    `请求次数：${formatNumber(usageTotals.requests)}`,
    `输入 Token：${formatNumber(usageTotals.promptTokens)}`,
    `输出 Token：${formatNumber(usageTotals.completionTokens)}`,
    `合计 Token：${formatNumber(usageTotals.totalTokens)}`,
    '',
    '说明：余额来自当前配置的 DeepSeek 官方账户；Token 用量为本机助手累计，不含其他客户端。'
  ].join('\n')
  const pages = await renderAnswerImages(text)
  if (!(await ensureSession())) throw new Error('身份失效：登录已过期，请重新登录')
  try {
    await uploadGeneratedPages(rootId, 'Reply: 余额与用量', pages)
  } finally {
    for (const page of pages) URL.revokeObjectURL(page.url)
  }
  await renameTo(rootId, note.fileId, withStatusPrefix(originalTitle, READ_PREFIX))
  log('success', '已生成余额与用量：' + originalTitle)
}

async function processMath(rootId: string, note: NoteItem, expression: string): Promise<void> {
  const originalTitle = String(note.fileName || '')
  if (!expression.trim()) throw new Error('/math 标题后需要函数表达式，例如 /math y=x^2')
  const page = await renderFunctionPlot(expression)
  if (!(await ensureSession())) throw new Error('身份失效：登录已过期，请重新登录')
  try {
    await uploadGeneratedPages(rootId, 'Reply: 函数图像 ' + expression.slice(0, 30), [page])
  } finally {
    if (page.url) URL.revokeObjectURL(page.url)
  }
  await renameTo(rootId, note.fileId, withStatusPrefix(originalTitle, READ_PREFIX))
  log('success', '已生成函数图像：' + originalTitle)
}

async function processQuestion(rootId: string, note: NoteItem, conversationId: number, question: string): Promise<void> {
  const originalTitle = String(note.fileName || '')
  const previous = processed[note.fileId]
  if (previous?.status === 'answered') {
    const answerFolder = previous.folderId || rootId
    if (await answerIsVisible(answerFolder, previous.answerFileId)) {
      await renameTo(rootId, note.fileId, withStatusPrefix(originalTitle, READ_PREFIX)).catch(() => {})
      return
    }
    delete processed[note.fileId]
    saveProcessed()
    log('error', '上次记录的回答笔记不存在，重新处理：' + originalTitle)
  }

  const archiveId = await ensureConversationFolder(rootId, conversationId)
  const history = conversationHistory(conversationId)
  const images = await (async () => {
    try {
      return await collectQuestionImages(note.fileId)
    } catch (error) {
      if (!question) throw error
      log('error', '读取题目图片失败，改为仅用标题回答：' + formatError(error))
      return []
    }
  })()
  if (!question && !images.length) throw new Error('标题没有提问文字，且笔记没有可读取的图片页面')

  const questionPages = await collectQuestionPageBlobs(note.fileId).catch(error => {
    log('error', '读取提问页面失败，只写回答页：' + formatError(error))
    return []
  })

  const completion = await requestAiCompletion(question, images, {
    apiUrl: assistantConfig.apiUrl,
    apiKey: assistantConfig.apiKey,
    model: assistantConfig.model,
    systemPrompt: assistantConfig.systemPrompt,
    vision: assistantConfig.vision
  }, history)
  addUsage(completion.usage)
  if (!(await ensureSession())) throw new Error('身份失效：登录已过期，请重新登录')

  const answerPages = await renderAnswerImages(completion.text)
  if (!answerPages.length) throw new Error('回答图片生成失败')
  log('info', '回答图片：' + answerPages.length + ' 页，' + NOTE_CANVAS.width + '×' + NOTE_CANVAS.height)
  const combined: PdfPageImage[] = [
    ...questionPages.map((blob, index) => ({
      pageNum: index + 1,
      blob,
      url: URL.createObjectURL(blob)
    })),
    ...answerPages
  ]
  try {
    const answerFileId = await uploadGeneratedPages(archiveId, buildAnswerTitle(originalTitle), combined)
    processed[note.fileId] = {
      status: 'answered',
      answerFileId,
      folderId: archiveId,
      title: originalTitle,
      at: Date.now()
    }
    saveProcessed()
    appendConversation(conversationId, question, completion.text)
  } finally {
    for (const page of combined) URL.revokeObjectURL(page.url)
  }
  await renameTo(rootId, note.fileId, withStatusPrefix(originalTitle, READ_PREFIX))
  log('success', '已回答会话 ' + conversationId + ' 并标记完成：' + originalTitle)
}

async function processNote(rootId: string, note: NoteItem): Promise<void> {
  const originalTitle = String(note.fileName || '')
  const command = parseCommand(originalTitle)
  if (!command) return
  assistantStatus.processingTitle = originalTitle
  log('info', '开始处理：' + originalTitle)
  try {
    await renameTo(rootId, note.fileId, withStatusPrefix(originalTitle, PROCESSING_PREFIX))
    if (command.type === 'delete') {
      await processDelete(rootId, note, command.conversationId)
    } else if (command.type === 'money') {
      await processMoney(rootId, note)
    } else if (command.type === 'math') {
      await processMath(rootId, note, command.text)
    } else {
      await processQuestion(rootId, note, command.conversationId, command.text)
    }
  } catch (error) {
    const message = formatError(error)
    log('error', '处理失败：' + originalTitle + ' · ' + message)
    if (isThrottleError(error)) {
      // 限流不是内容错误；恢复原题名，下一轮自动重试，避免误标 Failed。
      await restoreTitle(rootId, note.fileId, originalTitle)
    } else if (isAuthError(error)) {
      await restoreTitle(rootId, note.fileId, originalTitle)
    } else {
      await renameTo(rootId, note.fileId, withStatusPrefix(originalTitle, FAILED_PREFIX)).catch(() => {})
      if (command.type === 'question') {
        processed[note.fileId] = { status: 'failed', title: originalTitle, at: Date.now() }
        saveProcessed()
      }
    }
  } finally {
    assistantStatus.processingTitle = ''
  }
}

async function pollOnce() {
  if (!assistantConfig.enabled || assistantStatus.polling) return
  assistantStatus.polling = true
  assistantStatus.checks += 1
  assistantStatus.lastPollAt = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  assistantStatus.lastError = ''
  try {
    if (!(await ensureSession())) {
      log('error', '登录状态已失效，助手已暂停读取笔记；请重新登录')
      return
    }
    const folderId = await findFolderId()
    const nodes = await getNotesByParentId(folderId)
    const commands = nodes.filter(item => (item.type === 1 || item.type === 12) && isPendingCommandTitle(String(item.fileName || '')))
    assistantStatus.queueCount = commands.length
    assistantStatus.processingCount = nodes.filter(item => isProcessingTitle(String(item.fileName || ''))).length
    if (!commands.length) return
    await processNote(folderId, commands[0])
  } catch (error) {
    log('error', formatError(error))
  } finally {
    assistantStatus.polling = false
  }
}

let timer: number | null = null
let started = false
let wakeBound = false

function scheduleNext() {
  if (timer !== null) window.clearTimeout(timer)
  const seconds = Math.min(300, Math.max(10, assistantConfig.intervalSec))
  timer = window.setTimeout(() => {
    timer = null
    void tick()
  }, seconds * 1000)
}

async function tick() {
  if (!assistantConfig.enabled) {
    stopNoteAssistant()
    return
  }
  await pollOnce()
  if (assistantConfig.enabled) scheduleNext()
}

function bindWakeHandlers() {
  if (wakeBound) return
  wakeBound = true
  const wake = () => {
    if (assistantConfig.enabled && document.visibilityState !== 'hidden') void pollOnce()
  }
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('focus', wake)
}

export function startNoteAssistant() {
  if (!assistantConfig.enabled) {
    stopNoteAssistant()
    return
  }
  if (started) return
  started = true
  assistantStatus.running = true
  log('info', 'AI 笔记助手已启动，每 ' + assistantConfig.intervalSec + ' 秒检查一次')
  bindWakeHandlers()
  void tick()
}

export function stopNoteAssistant() {
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
  started = false
  assistantStatus.running = false
}

export function restartNoteAssistant() {
  stopNoteAssistant()
  startNoteAssistant()
}

export function initializeNoteAssistant() {
  loadAssistantConfig()
  if (assistantConfig.enabled) startNoteAssistant()
}

export async function runNoteAssistantNow(): Promise<void> {
  await pollOnce()
}

export async function testAiConnection(): Promise<string> {
  const answer = await requestAiAnswer('请只回复“连接正常”。', [], {
    apiUrl: assistantConfig.apiUrl,
    apiKey: assistantConfig.apiKey,
    model: assistantConfig.model,
    systemPrompt: '你是连接测试助手，只回复用户要求的内容。',
    vision: false
  })
  return answer.slice(0, 120)
}

/** 清除本地已处理记录；不会删除或修改云端笔记。 */
export function clearAssistantState() {
  processed = {}
  saveProcessed()
  log('info', '已清除本地处理记录')
}
