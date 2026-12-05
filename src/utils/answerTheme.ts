/** AI 回答图片的独立主题（不影响应用界面主题）。 */
import { fontCssStack } from './themePalette'

export type AnswerAlign = 'left' | 'center' | 'right'
export type AnswerBrandPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' | 'hidden'

export interface AnswerTheme {
  showTitle: boolean
  title: string
  latinFont: string
  cjkFont: string
  titleBold: boolean
  titleAlign: AnswerAlign
  titleSize: number
  bodyAlign: AnswerAlign
  bodySize: number
  subheadingSize: number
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
  latinFont: 'Microsoft YaHei',
  cjkFont: 'Microsoft YaHei',
  titleBold: true,
  titleAlign: 'left',
  titleSize: 64,
  bodyAlign: 'left',
  bodySize: 56,
  subheadingSize: 64,
  background: '#ffffff',
  text: '#29242d',
  brandPosition: 'bottom-right',
  paddingTop: 80,
  paddingBottom: 80,
  paddingX: 40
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
      latinFont: typeof saved?.latinFont === 'string' && saved.latinFont.trim()
        ? saved.latinFont.trim().slice(0, 80)
        : typeof saved?.fontFamily === 'string' && saved.fontFamily.trim()
          ? saved.fontFamily.trim().slice(0, 80)
          : DEFAULT_ANSWER_THEME.latinFont,
      cjkFont: typeof saved?.cjkFont === 'string' && saved.cjkFont.trim()
        ? saved.cjkFont.trim().slice(0, 80)
        : typeof saved?.fontFamily === 'string' && saved.fontFamily.trim()
          ? saved.fontFamily.trim().slice(0, 80)
          : DEFAULT_ANSWER_THEME.cjkFont,
      titleBold: saved?.titleBold !== false,
      titleAlign: ['left', 'center', 'right'].includes(saved?.titleAlign) ? saved.titleAlign : DEFAULT_ANSWER_THEME.titleAlign,
      titleSize: number(saved?.titleSize, DEFAULT_ANSWER_THEME.titleSize, 24, 120),
      bodyAlign: ['left', 'center', 'right'].includes(saved?.bodyAlign) ? saved.bodyAlign : DEFAULT_ANSWER_THEME.bodyAlign,
      bodySize: number(saved?.bodySize, DEFAULT_ANSWER_THEME.bodySize, 20, 120),
      subheadingSize: number(saved?.subheadingSize, DEFAULT_ANSWER_THEME.subheadingSize, 20, 120),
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

export function answerFontStack(latinFont: string, cjkFont = latinFont): string {
  const clean = (value: string) => String(value || '').replace(/["\\\r\n]/g, '').trim()
  return fontCssStack(clean(latinFont), clean(cjkFont))
}

export function saveAnswerTheme(theme: AnswerTheme): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...theme }))
  } catch {
    /* 本地存储不可用时仅当前渲染生效 */
  }
}
