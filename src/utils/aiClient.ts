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

const DEFAULT_SYSTEM_PROMPT = [
  '你是中育云笔记里的学习助手。',
  '用户会把问题写在笔记标题里，可能同时附上题目页面截图。',
  '请用简体中文回答，先给结论再给必要步骤；不确定时说明不确定，不要编造。',
  '回答会渲染成笔记页面，请使用纯文本或简单 Markdown，不要超过 1200 字。'
].join('\n')

export async function requestAiAnswer(
  question: string,
  images: string[],
  config: AiEndpointConfig
): Promise<string> {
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
    return answer
  } catch (error) {
    if ((error as any)?.name === 'AbortError') throw new Error('AI 请求超时（120 秒）')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}
