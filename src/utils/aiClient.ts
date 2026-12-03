/**
 * OpenAI 兼容的 Chat Completions 客户端。
 * 支持纯文本与 vision（image_url data URL）两种模式；不把模型密钥写进源码。
 */
import { extractChatText, normalizeChatEndpoint } from './noteAssistant'

export interface AiEndpointConfig {
  apiUrl: string
  apiKey: string
  model: string
  systemPrompt: string
  vision: boolean
}

export interface ChatHistoryMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface AiUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export interface AiCompletion {
  text: string
  usage: AiUsage | null
}

export interface AccountBalance {
  currency: string
  total: string
  granted: string
  toppedUp: string
}

const DEFAULT_SYSTEM_PROMPT = [
  '你是中育云笔记里的学习助手。',
  '用户会把问题写在笔记标题里，可能同时附上题目页面截图。',
  '请用简体中文回答，先给结论再给必要步骤；不确定时说明不确定，不要编造。',
  '回答会渲染成笔记页面，请使用纯文本或简单 Markdown，不要超过 1200 字。'
].join('\n')

export async function requestAiCompletion(
  question: string,
  images: string[],
  config: AiEndpointConfig,
  history: ChatHistoryMessage[] = []
): Promise<AiCompletion> {
  const endpoint = normalizeChatEndpoint(config.apiUrl)
  if (!endpoint) throw new Error('未配置 AI 接口地址')
  if (!config.model.trim()) throw new Error('未配置模型名称')

  const text = question.trim() || '请阅读笔记页面中的内容，概括题目并给出解答。'
  const content: any = config.vision && images.length
    ? [
        { type: 'text', text },
        ...images.map(url => ({ type: 'image_url', image_url: { url } }))
      ]
    : text + (images.length && !config.vision ? '\n\n（当前未启用图片输入，仅根据文字提问回答。）' : '')

  const historyMessages = history
    .filter(item => item.role === 'user' || item.role === 'assistant')
    .slice(-12)
    .map(item => ({ role: item.role, content: String(item.content || '').slice(0, 6000) }))

  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 120000)
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (config.apiKey.trim()) headers.Authorization = 'Bearer ' + config.apiKey.trim()
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model.trim(),
        temperature: 0.2,
        max_tokens: 2500,
        messages: [
          { role: 'system', content: config.systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT },
          ...historyMessages,
          { role: 'user', content }
        ]
      })
    })
    const bodyText = await response.text()
    if (!response.ok) {
      throw new Error('AI 接口返回 ' + response.status + '：' + bodyText.slice(0, 300))
    }
    let payload: any
    try {
      payload = JSON.parse(bodyText)
    } catch {
      throw new Error('AI 接口返回的不是 JSON：' + bodyText.slice(0, 200))
    }
    const answer = extractChatText(payload)
    if (!answer) throw new Error('AI 接口没有返回文本内容')
    const rawUsage = payload?.usage
    const usage: AiUsage | null = rawUsage && Number.isFinite(Number(rawUsage.total_tokens))
      ? {
          promptTokens: Number(rawUsage.prompt_tokens) || 0,
          completionTokens: Number(rawUsage.completion_tokens) || 0,
          totalTokens: Number(rawUsage.total_tokens) || 0
        }
      : null
    return { text: answer, usage }
  } catch (error) {
    if ((error as any)?.name === 'AbortError') throw new Error('AI 请求超时（120 秒）')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

export async function requestAiAnswer(
  question: string,
  images: string[],
  config: AiEndpointConfig,
  history: ChatHistoryMessage[] = []
): Promise<string> {
  return (await requestAiCompletion(question, images, config, history)).text
}

/** DeepSeek 官方余额接口；其他 OpenAI 兼容服务返回 null。 */
export async function fetchAccountBalance(config: AiEndpointConfig): Promise<AccountBalance[]> {
  let endpoint: URL
  try {
    endpoint = new URL(normalizeChatEndpoint(config.apiUrl))
  } catch {
    return []
  }
  if (!/(^|\.)deepseek\.com$/i.test(endpoint.hostname)) return []
  const url = endpoint.origin + '/user/balance'
  const headers: Record<string, string> = {}
  if (config.apiKey.trim()) headers.Authorization = 'Bearer ' + config.apiKey.trim()
  const response = await fetch(url, { headers })
  const body = await response.text()
  if (!response.ok) throw new Error('余额接口返回 ' + response.status + '：' + body.slice(0, 200))
  let payload: any
  try {
    payload = JSON.parse(body)
  } catch {
    throw new Error('余额接口返回的不是 JSON')
  }
  const infos = Array.isArray(payload?.balance_infos) ? payload.balance_infos : []
  return infos.map((item: any) => ({
    currency: String(item.currency || 'CNY'),
    total: String(item.total_balance ?? '0'),
    granted: String(item.granted_balance ?? '0'),
    toppedUp: String(item.topped_up_balance ?? '0')
  }))
}

