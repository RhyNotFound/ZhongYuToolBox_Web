/** AI 回答图片的独立主题（不影响应用界面主题）。 */

export type AnswerAlign = 'left' | 'center' | 'right'
export type AnswerBrandPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' | 'hidden'

export interface AnswerTheme {
  showTitle: boolean
  title: string
  titleAlign: AnswerAlign
  titleSize: number
  bodyAlign: AnswerAlign
  bodySize: number
  background: string
  text: string
  brandPosition: AnswerBrandPosition
  paddingTop: number
  paddingBottom: number
  paddingX: number
}

export const DEFAULT_ANSWER_THEME: Readonly<AnswerTheme> = Object.freeze({
  showTitle: false,
  title: '',
  titleAlign: 'left',
  titleSize: 64,
  bodyAlign: 'left',
  bodySize: 56,
  background: '#ffffff',
  text: '#29242d',
  brandPosition: 'bottom-right',
  paddingTop: 120,
  paddingBottom: 120,
  paddingX: 20
})

const KEY = 'aoki-answer-theme-v1'

function color(value: unknown, fallback: string): string {
  const text = String(value || '').trim()
  return /^#[0-9a-f]{6}$/i.test(text) ? text : fallback
}

function number(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback
}

export function loadAnswerTheme(): AnswerTheme {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_ANSWER_THEME }
    const saved = JSON.parse(raw)
    return {
      showTitle: saved?.showTitle === true,
      title: typeof saved?.title === 'string' ? saved.title.slice(0, 80) : '',
      titleAlign: ['left', 'center', 'right'].includes(saved?.titleAlign) ? saved.titleAlign : DEFAULT_ANSWER_THEME.titleAlign,
      titleSize: number(saved?.titleSize, DEFAULT_ANSWER_THEME.titleSize, 24, 120),
      bodyAlign: ['left', 'center', 'right'].includes(saved?.bodyAlign) ? saved.bodyAlign : DEFAULT_ANSWER_THEME.bodyAlign,
      bodySize: number(saved?.bodySize, DEFAULT_ANSWER_THEME.bodySize, 20, 120),
      background: color(saved?.background, DEFAULT_ANSWER_THEME.background),
      text: color(saved?.text, DEFAULT_ANSWER_THEME.text),
      brandPosition: ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'hidden'].includes(saved?.brandPosition)
        ? saved.brandPosition
        : DEFAULT_ANSWER_THEME.brandPosition,
      paddingTop: number(saved?.paddingTop, DEFAULT_ANSWER_THEME.paddingTop, 0, 400),
      paddingBottom: number(saved?.paddingBottom, DEFAULT_ANSWER_THEME.paddingBottom, 0, 400),
      paddingX: number(saved?.paddingX, DEFAULT_ANSWER_THEME.paddingX, 0, 400)
    }
  } catch {
    return { ...DEFAULT_ANSWER_THEME }
  }
}

export function saveAnswerTheme(theme: AnswerTheme): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...theme }))
  } catch {
    /* 本地存储不可用时仅当前渲染生效 */
  }
}
