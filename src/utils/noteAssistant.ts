/**
 * 笔记助手协议：用笔记标题作为队列，避免依赖文本笔记正文格式。
 *
 * 提问：/DeepSeek [thread:xxx] 问题……
 * 处理：[处理中] /DeepSeek ...
 * 完成：[已读] /DeepSeek ...
 * 失败：[失败] /DeepSeek ...
 */

export const QUESTION_PREFIX = '/DeepSeek'
export const PROCESSING_PREFIX = '[处理中] '
export const READ_PREFIX = '[已读] '
export const FAILED_PREFIX = '[失败] '

const QUESTION_RE = /^\/DeepSeek(?:\s+|$)([\s\S]*)$/i

/** 标题是否为待处理提问（不包含任何助手状态前缀）。 */
export function isQuestionTitle(title: string): boolean {
  const name = String(title || '').trim()
  if (!QUESTION_RE.test(name)) return false
  return ![PROCESSING_PREFIX, READ_PREFIX, FAILED_PREFIX].some(prefix => name.startsWith(prefix))
}

/** 去掉 /DeepSeek 前缀后的提问文本；不是提问时返回空字符串。 */
export function questionFromTitle(title: string): string {
  const name = String(title || '').trim()
  const match = name.match(QUESTION_RE)
  return match ? match[1].trim() : ''
}

/** 为标题加状态前缀；已有同前缀时不重复添加。 */
export function withStatusPrefix(title: string, prefix: string, limit = 96): string {
  const name = String(title || '').trim()
  const body = name.startsWith(prefix) ? name.slice(prefix.length) : name
  const next = prefix + body
  return next.length <= limit ? next : next.slice(0, limit)
}

/** 回答笔记标题：使用 Reply: 前缀，且不包含 /DeepSeek，避免被轮询器再次当成提问。 */
export function buildAnswerTitle(questionTitle: string, limit = 48): string {
  const question = questionFromTitle(questionTitle) || String(questionTitle || '').trim()
  const cleaned = question.replace(/^\[(?:已读|处理中|失败)\]\s*/,'').replace(/^(?:Reply:|答[：:])\s*/i, '').trim()
  const base = cleaned ? 'Reply: ' + cleaned : 'Reply: 笔记问题'
  return base.length <= limit ? base : base.slice(0, limit) + '…'
}

/** 规范化 OpenAI 兼容的 chat completions 地址。 */
export function normalizeChatEndpoint(value: string): string {
  const url = String(value || '').trim().replace(/\/+$/, '')
  if (!url) return ''
  if (/\/chat\/completions$/i.test(url)) return url
  if (/\/v1$/i.test(url)) return url + '/chat/completions'
  return url + '/chat/completions'
}

/** 从 AI 响应中提取纯文本内容（兼容字符串和分块数组）。 */
export function extractChatText(payload: any): string {
  const content = payload?.choices?.[0]?.message?.content
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) {
    return content.map(part => typeof part === 'string' ? part : part?.text || '').join('').trim()
  }
  if (typeof payload?.choices?.[0]?.text === 'string') return payload.choices[0].text.trim()
  return ''
}

/** 把 Markdown 简化成适合画布排版的纯文本，保留段落与列表。 */
export function answerPlainText(markdown: string): string {
  return String(markdown || '')
    .replace(/```[\s\S]*?```/g, block => block.replace(/```[a-zA-Z0-9_-]*\n?/g, ''))
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
