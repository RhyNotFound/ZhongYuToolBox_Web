/**
 * 笔记助手协议：用笔记标题作为队列，避免依赖文本笔记正文格式。
 *
 * 提问：/ds [1-256] 问题……（兼容旧版 /DS、/DeepSeek）
 * 删除：/ds [1-256] del
 * 余额：/money
 * 处理：Processing/ds ...
 * 完成：Processed/ds ...
 * 失败：Failed/ds ...
 */

export const QUESTION_PREFIX = '/ds'
export const PROCESSING_PREFIX = 'Processing'
export const READ_PREFIX = 'Processed'
export const FAILED_PREFIX = 'Failed'

/** 旧版本状态前缀，继续识别，避免旧笔记卡住。 */
const LEGACY_STATUS_PREFIXES = ['[处理中]', '[已读]', '[失败]']
const STATUS_PREFIXES = [PROCESSING_PREFIX, READ_PREFIX, FAILED_PREFIX, ...LEGACY_STATUS_PREFIXES]

export type CommandType = 'question' | 'delete' | 'money'

export interface ParsedCommand {
  type: CommandType
  /** 会话编号，1-256；没有编号时默认 1。 */
  conversationId: number
  /** 去掉命令后的文本（问题）。 */
  text: string
}

/** 移除标题开头的任意助手状态前缀。 */
export function stripStatusPrefix(title: string): string {
  let name = String(title || '').trim()
  let changed = true
  while (changed) {
    changed = false
    for (const prefix of STATUS_PREFIXES) {
      if (name.startsWith(prefix)) {
        name = name.slice(prefix.length).trim()
        changed = true
        break
      }
    }
  }
  return name
}

function hasStatusPrefix(title: string): boolean {
  const name = String(title || '').trim()
  return STATUS_PREFIXES.some(prefix => name.startsWith(prefix))
}

/**
 * 解析标题命令。
 * - `/ds 114 问题`：会话 114
 * - `/ds 114 del`：删除会话 114
 * - `/money`：查询余额与用量
 */
export function parseCommand(title: string): ParsedCommand | null {
  const name = stripStatusPrefix(title)
  if (!name) return null

  if (/^\/money(?:\s+|$)/i.test(name)) {
    return { type: 'money', conversationId: 1, text: '' }
  }

  const match = name.match(/^\/(?:ds|deepseek)(?:\s+|$)([\s\S]*)$/i)
  if (!match) return null
  let rest = match[1].trim()
  let conversationId = 1
  const numbered = rest.match(/^(\d{1,3})(?:\s+|$)([\s\S]*)$/)
  if (numbered) {
    const id = Number(numbered[1])
    if (id >= 1 && id <= 256) {
      conversationId = id
      rest = numbered[2].trim()
    }
  }
  if (/^del(?:\s+|$)/i.test(rest)) {
    return { type: 'delete', conversationId, text: '' }
  }
  return { type: 'question', conversationId, text: rest }
}

/** 标题是否为待处理提问（不包含任何助手状态前缀）。 */
export function isQuestionTitle(title: string): boolean {
  if (hasStatusPrefix(title)) return false
  return parseCommand(title)?.type === 'question'
}

/** 标题是否为待处理的任意命令（提问、删除、余额、绘图）。 */
export function isPendingCommandTitle(title: string): boolean {
  if (hasStatusPrefix(title)) return false
  return parseCommand(title) !== null
}

/** 是否处于 Processing 状态（兼容旧版 [处理中]）。 */
export function isProcessingTitle(title: string): boolean {
  const name = String(title || '').trim()
  return name.startsWith(PROCESSING_PREFIX) || name.startsWith('[处理中]')
}

/** 去掉命令前缀后的提问文本；不是提问时返回空字符串。 */
export function questionFromTitle(title: string): string {
  const parsed = parseCommand(title)
  return parsed?.type === 'question' ? parsed.text : ''
}

/** 为标题加状态前缀；已有状态前缀时先移除再添加。 */
export function withStatusPrefix(title: string, prefix: string, limit = 96): string {
  const body = stripStatusPrefix(title)
  const next = prefix + body
  return next.length <= limit ? next : next.slice(0, limit)
}

/** 回答笔记标题：使用 Reply: 前缀，且不包含命令前缀。 */
export function buildAnswerTitle(questionTitle: string, limit = 48): string {
  const parsed = parseCommand(questionTitle)
  const question = parsed?.type === 'question' ? parsed.text : stripStatusPrefix(questionTitle)
  const cleaned = question.replace(/^(?:Reply:|答[：:])\s*/i, '').trim()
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

const SUBSCRIPT: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
  a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ',
  m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ',
  u: 'ᵤ', v: 'ᵥ', x: 'ₓ'
}

const SUPERSCRIPT: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  n: 'ⁿ', i: 'ⁱ'
}

function toScript(source: string, map: Record<string, string>): string {
  return Array.from(source).map(char => map[char] || map[char.toLowerCase()] || char).join('')
}

/** 把 H_2SO_4、x^2、a_{n+1} 之类转成 Unicode 上下标，避免画布直接显示下划线/脱字符。 */
export function applySubSuperscripts(text: string): string {
  return String(text || '')
    .replace(/_\{([^{}]+)\}/g, (_, value) => toScript(String(value), SUBSCRIPT))
    .replace(/\^\{([^{}]+)\}/g, (_, value) => toScript(String(value), SUPERSCRIPT))
    .replace(/_([0-9])/g, (_, value) => toScript(String(value), SUBSCRIPT))
    .replace(/_([A-Za-z])/g, (_, value) => toScript(String(value), SUBSCRIPT))
    .replace(/\^([0-9])/g, (_, value) => toScript(String(value), SUPERSCRIPT))
    .replace(/\^([A-Za-z])/g, (_, value) => toScript(String(value), SUPERSCRIPT))
}

const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ',
  eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ',
  nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', rho: 'ρ', sigma: 'σ',
  tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω'
}

const LATEX_SYMBOLS: Record<string, string> = {
  times: '×', div: '÷', cdot: '·', pm: '±', mp: '∓', le: '≤', leq: '≤',
  ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡',
  infty: '∞', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆',
  cup: '∪', cap: '∩', to: '→', rightarrow: '→', leftarrow: '←',
  Leftrightarrow: '⇔', Rightarrow: '⇒', sum: 'Σ', prod: '∏',
  int: '∫', oint: '∮', partial: '∂', nabla: '∇', angle: '∠',
  perp: '⊥', parallel: '∥', degree: '°', circ: '∘', prime: '′',
  ldots: '…', cdots: '⋯', therefore: '∴', because: '∵'
}

function chemistryToPlain(source: string): string {
  return applySubSuperscripts(
    String(source || '')
      .replace(/([A-Za-z\)\]])(\d+)/g, '$1_$2')
      .replace(/\^(\d*[+-])/g, '^$1')
  )
}

function readGroup(source: string, start: number): { text: string; end: number } | null {
  if (source[start] !== '{') return null
  let depth = 0
  for (let i = start; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') {
      depth--
      if (depth === 0) return { text: source.slice(start + 1, i), end: i + 1 }
    }
  }
  return null
}

/** 递归展开 \frac/\dfrac，支持嵌套花括号（如 \frac{x^{2}}{2}）。 */
function expandFractions(source: string): string {
  let text = String(source || '')
  let output = ''
  let index = 0
  while (index < text.length) {
    const match = /^\\(?:d?frac)\s*/.exec(text.slice(index))
    if (!match) {
      output += text[index++]
      continue
    }
    const firstStart = index + match[0].length
    const first = readGroup(text, firstStart)
    if (!first) {
      output += text[index++]
      continue
    }
    const secondStart = first.end
    const second = readGroup(text, secondStart)
    if (!second) {
      output += text[index++]
      continue
    }
    output += `(${expandFractions(first.text)})/(${expandFractions(second.text)})`
    index = second.end
  }
  return output
}

/** 把常见 LaTeX 命令转成画布可显示的 Unicode/纯文本，避免出现裸露的 \\frac、\\sqrt。 */
export function latexToPlain(source: string): string {
  let text = expandFractions(String(source || ''))
  text = text
    .replace(/\\(?:left|right|big|Big|bigg|Bigg)\s*/g, '')
    .replace(/\\displaystyle\s*/g, '')
    .replace(/\\text\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:mathrm|mathbf|mathit|mathsf|mathtt|operatorname)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\ce\s*\{([^{}]*)\}/g, (_, value) => chemistryToPlain(String(value)))
    .replace(/\\pu\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\dfrac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, '($1)√($2)')
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
    .replace(/\\(?:overline|vec|overrightarrow|widehat)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\([{}])/g, '$1')
    .replace(/\\begin\{[^{}]+\}/g, '')
    .replace(/\\end\{[^{}]+\}/g, '')
    .replace(/\\\\/g, '\n')
    .replace(/&/g, ' ')
    .replace(/\\(?:quad|qquad)\s*/g, '  ')
    .replace(/\\[,;:!]\s*/g, ' ')
    .replace(/\\([A-Za-z]+)/g, (_, name) => LATEX_SYMBOLS[name] || GREEK[name] || '')
  return text
}

/** 把 Markdown 简化成适合画布排版的纯文本，保留段落与列表，并修复上下标。 */
export function answerPlainText(markdown: string): string {
  const text = String(markdown || '')
    .replace(/```[\s\S]*?```/g, block => block.replace(/```[a-zA-Z0-9_-]*\n?/g, ''))
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\\\[([\s\S]*?)\\\]/g, '$1')
    .replace(/\\\(([\s\S]*?)\\\)/g, '$1')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return applySubSuperscripts(latexToPlain(text))
}

export interface AnswerLine {
  text: string
  heading: boolean
}

/** 按行保留 Markdown 标题标记，供回答画布分别设置正文/小标题字号。 */
export function answerLines(markdown: string): AnswerLine[] {
  const source = String(markdown || '')
    .replace(/```[\s\S]*?```/g, block => block.replace(/```[a-zA-Z0-9_-]*\n?/g, ''))
  return source.split('\n').map(raw => {
    const heading = raw.match(/^#{1,6}\s+(.*)$/)
    const boldHeading = !heading && raw.match(/^\s*(?:\*\*|__)(.+?)(?:\*\*|__)\s*$/)
    const content = heading ? heading[1] : boldHeading ? boldHeading[1] : raw
    return {
      text: answerPlainText(content),
      heading: !!(heading || boldHeading)
    }
  })
}
