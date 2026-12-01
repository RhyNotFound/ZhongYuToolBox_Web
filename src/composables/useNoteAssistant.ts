/**
 * 本地 AI 笔记助手（应用内轮询版）。
 *
 * 协议：
 *   /DS 问题……                  → 待处理（兼容旧版 /DeepSeek）
 *   [处理中] /DS 问题……         → 已取走，正在请求模型
 *   [已读] /DS 问题……           → 已生成回答
 *   [失败] /DS 问题……           → 失败，需人工处理
 *
 * 提问笔记使用图片/PDF 笔记；回答会渲染为图片页并新建一条图片笔记。
 * 定时器只在应用打开期间运行；所有数据都走当前登录账号的官方接口。
 */
import { reactive, ref } from 'vue'
import { getAllNoteNodes, getNoteResources, getNotesByParentId, moveNotesToFolder, renameNote, type NoteItem } from '@/api/note'
import { generateCustomFileId, uploadPdfAsNote } from '@/api/pdfNote'
import { requestAiAnswer } from '@/utils/aiClient'
import { renderAnswerImages } from '@/utils/answerCanvas'
import {
  FAILED_PREFIX,
  PROCESSING_PREFIX,
  READ_PREFIX,
  buildAnswerTitle,
  isQuestionTitle,
  questionFromTitle,
  withStatusPrefix
} from '@/utils/noteAssistant'
import { resourceFetchUrl } from '@/utils/proxy'
import { formatError } from '@/utils/errorText'
import { NOTE_CANVAS } from '@/utils/noteCanvas'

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
const OSS_BASE = 'http://friday-note.oss-cn-hangzhou.aliyuncs.com/'
const IMG_EXT_RE = /\.(jpg|jpeg|png|webp|gif|bmp)$/i
const MAX_QUESTION_IMAGES = 6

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
    } catch {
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
  const images = resources
    .filter(isImageResource)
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

async function processQuestion(folderId: string, note: NoteItem): Promise<void> {
  const originalTitle = String(note.fileName || '')
  const question = questionFromTitle(originalTitle)
  const previous = processed[note.fileId]
  if (previous?.status === 'answered') {
    if (await answerIsVisible(folderId, previous.answerFileId)) {
      await renameTo(folderId, note.fileId, withStatusPrefix(originalTitle, READ_PREFIX)).catch(() => {})
      return
    }
    // 旧记录声称已回答，但文件夹里找不到回答笔记：撤销记录并重新处理，
    // 不能把没有回答的提问直接标记为已读。
    delete processed[note.fileId]
    saveProcessed()
    log('error', '上次记录的回答笔记不存在，重新处理：' + originalTitle)
  }

  assistantStatus.processingTitle = originalTitle
  log('info', '开始处理：' + originalTitle)
  try {
    await renameTo(folderId, note.fileId, withStatusPrefix(originalTitle, PROCESSING_PREFIX))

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

    const answer = await requestAiAnswer(question, images, {
      apiUrl: assistantConfig.apiUrl,
      apiKey: assistantConfig.apiKey,
      model: assistantConfig.model,
      systemPrompt: assistantConfig.systemPrompt,
      vision: assistantConfig.vision
    })
    // AI 调用可能持续一两分钟，上传前再次确认学校会话仍然有效。
    if (!(await ensureSession())) throw new Error('身份失效：登录已过期，请重新登录')
    const pages = await renderAnswerImages(answer)
    if (!pages.length) throw new Error('回答图片生成失败')
    log('info', '回答图片：' + pages.length + ' 页，' + NOTE_CANVAS.width + '×' + NOTE_CANVAS.height)
    try {
      const answerFileId = generateCustomFileId()
      await uploadPdfAsNote({
        images: pages,
        noteName: buildAnswerTitle(originalTitle),
        parentId: folderId,
        fileId: answerFileId,
        replaceThumbnail: true
      })
      // 只有回答笔记真的出现在文件夹且有资源页面时才允许标记已读。
      if (!(await answerIsVisible(folderId, answerFileId))) {
        throw new Error('回答笔记校验失败：文件夹中没有找到刚创建的回答，未标记已读')
      }
      processed[note.fileId] = { status: 'answered', answerFileId, title: originalTitle, at: Date.now() }
      saveProcessed()
    } finally {
      for (const page of pages) URL.revokeObjectURL(page.url)
    }

    await renameTo(folderId, note.fileId, withStatusPrefix(originalTitle, READ_PREFIX))
    log('success', '已回答并标记已读：' + originalTitle)
  } catch (error) {
    const message = formatError(error)
    log('error', '处理失败：' + originalTitle + ' · ' + message)
    if (isAuthError(error)) {
      // 登录失效时恢复原题名，重新登录后可以继续处理，不制造“已读”假象。
      await renameTo(folderId, note.fileId, originalTitle).catch(() => {})
    } else {
      await renameTo(folderId, note.fileId, withStatusPrefix(originalTitle, FAILED_PREFIX)).catch(() => {})
      processed[note.fileId] = { status: 'failed', title: originalTitle, at: Date.now() }
      saveProcessed()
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
    const questions = nodes.filter(item => (item.type === 1 || item.type === 12) && isQuestionTitle(String(item.fileName || '')))
    assistantStatus.queueCount = questions.length
    assistantStatus.processingCount = nodes.filter(item => String(item.fileName || '').startsWith(PROCESSING_PREFIX)).length
    if (!questions.length) return
    await processQuestion(folderId, questions[0])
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
