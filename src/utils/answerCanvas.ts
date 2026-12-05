/**
 * 把 AI 回答渲染成笔记单页画布尺寸（2880×1800）的图片页。
 * 默认不显示标题；可在自定义主题中开启标题、调整对齐/字号/颜色和品牌位置。
 */
import type { PdfPageImage } from './pdf'
import { answerLines } from './noteAssistant'
import { answerFontStack, loadAnswerTheme, type AnswerAlign, type AnswerBrandPosition, type AnswerTheme } from './answerTheme'

/** 回答页与笔记模板统一为 2200×1309，避免预览/页面按不同比例二次缩放。 */
export const ANSWER_CANVAS = Object.freeze({ width: 2200, height: 1309 })
const PAGE_WIDTH = ANSWER_CANVAS.width
const PAGE_HEIGHT = ANSWER_CANVAS.height
const BRAND_COLOR = '#5786FE'
const BRAND_FONT = '600 30px "Segoe UI", "Microsoft YaHei", sans-serif'

export async function loadDeepSeekIcon(): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined' || typeof document === 'undefined') return null
  const href = new URL('deepseek.svg', document.baseURI).href
  return await new Promise(resolve => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = href
  })
}

function drawBrand(
  context: CanvasRenderingContext2D,
  icon: HTMLImageElement | null,
  position: AnswerBrandPosition,
  margin: number
) {
  if (position === 'hidden') return
  const label = 'deepseek'
  const textY = position.startsWith('top') ? 56 : PAGE_HEIGHT - 56
  context.font = BRAND_FONT
  const textWidth = context.measureText(label).width
  const iconSize = 34
  const left = margin
  const right = PAGE_WIDTH - margin
  const textX = position.endsWith('right') ? right - textWidth : left + iconSize + 12
  const iconX = position.endsWith('right') ? textX - iconSize - 12 : left
  if (icon) {
    context.drawImage(icon, iconX, textY - iconSize + 8, iconSize, iconSize)
  } else {
    context.fillStyle = BRAND_COLOR
    context.beginPath()
    context.roundRect(iconX, textY - iconSize + 8, iconSize, iconSize, 8)
    context.fill()
    context.fillStyle = '#ffffff'
    context.font = '600 17px "Segoe UI", sans-serif'
    context.fillText('DS', iconX + 6, textY - 8)
    context.font = BRAND_FONT
  }
  context.fillStyle = BRAND_COLOR
  context.fillText(label, textX, textY)
}

function wrapText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) {
      lines.push('')
      continue
    }
    const tokens = paragraph.match(/[\u4e00-\u9fff]|[^\s\u4e00-\u9fff]+|\s+/g) || [paragraph]
    let line = ''
    const pushLine = () => { lines.push(line.replace(/\s+$/, '')); line = '' }
    for (const token of tokens) {
      if (!line && /^\s+$/.test(token)) continue
      const candidate = line + token
      if (context.measureText(candidate).width <= maxWidth) {
        line = candidate
        continue
      }
      if (line) pushLine()
      if (context.measureText(token).width <= maxWidth) {
        line = token.trimStart()
        continue
      }
      for (const char of token) {
        const next = line + char
        if (context.measureText(next).width > maxWidth && line) pushLine()
        line += char
      }
    }
    if (line.trim()) pushLine()
  }
  return lines
}

function drawAlignedLine(
  context: CanvasRenderingContext2D,
  line: string,
  y: number,
  align: AnswerAlign,
  paddingX: number
) {
  const left = paddingX
  const right = PAGE_WIDTH - paddingX
  const x = align === 'center' ? PAGE_WIDTH / 2 : align === 'right' ? right : left
  context.textAlign = align
  context.fillText(line, x, y)
  context.textAlign = 'left'
}

function bodyFont(theme: AnswerTheme, size = theme.bodySize): string {
  return `${size}px ${answerFontStack(theme.latinFont, theme.cjkFont)}`
}

function subheadingFont(theme: AnswerTheme): string {
  return `600 ${theme.subheadingSize}px ${answerFontStack(theme.latinFont, theme.cjkFont)}`
}

function titleFont(theme: AnswerTheme): string {
  return `${theme.titleBold ? 700 : 400} ${theme.titleSize}px ${answerFontStack(theme.latinFont, theme.cjkFont)}`
}

export async function renderAnswerImages(answer: string, fallbackTitle = ''): Promise<PdfPageImage[]> {
  if (typeof document === 'undefined') throw new Error('当前环境不支持画布渲染')
  const lines = answerLines(answer)
  if (!lines.some(line => line.text.trim())) throw new Error('AI 回答为空')
  const theme = loadAnswerTheme()
  const icon = await loadDeepSeekIcon()
  const pages: PdfPageImage[] = []
  const paddingX = theme.paddingX
  const contentWidth = Math.max(200, PAGE_WIDTH - paddingX * 2)
  const titleText = (theme.title.trim() || fallbackTitle.trim()).slice(0, 120)
  const showTitle = theme.showTitle && !!titleText
  const titleLineHeight = Math.max(30, Math.round(theme.titleSize * 1.35))
  const bodyMaxY = PAGE_HEIGHT - Math.max(theme.paddingBottom, 90)

  const newPage = () => {
    const canvas = document.createElement('canvas')
    canvas.width = PAGE_WIDTH
    canvas.height = PAGE_HEIGHT
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建绘图上下文')
    context.fillStyle = theme.background
    context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    context.fillStyle = theme.text
    context.font = bodyFont(theme)
    return { canvas, context }
  }

  let { canvas, context } = newPage()
  let y = theme.paddingTop
  let firstPage = true

  const flush = async () => {
    drawBrand(context, icon, theme.brandPosition, Math.max(40, paddingX))
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.92))
    if (!blob) throw new Error('回答图片生成失败')
    pages.push({ pageNum: pages.length + 1, blob, url: URL.createObjectURL(blob) })
  }

  const drawTitle = () => {
    if (!firstPage || !showTitle) return
    context.fillStyle = theme.text
    context.font = titleFont(theme)
    const titleLines = wrapText(context, titleText, contentWidth)
    let titleY = Math.max(theme.paddingTop, titleLineHeight)
    for (const line of titleLines) {
      drawAlignedLine(context, line, titleY, theme.titleAlign, paddingX)
      titleY += titleLineHeight
    }
    y = titleY + Math.round(theme.bodySize * 0.35)
    context.fillStyle = theme.text
    context.font = bodyFont(theme)
  }

  drawTitle()
  for (const sourceLine of lines) {
    if (!sourceLine.text.trim()) {
      y += Math.max(20, Math.round(theme.bodySize * 0.8))
      continue
    }
    if (sourceLine.heading) {
      context.fillStyle = theme.text
      context.font = subheadingFont(theme)
      const lineHeight = Math.max(24, Math.round(theme.subheadingSize * 1.5))
      const wrapped = wrapText(context, sourceLine.text, contentWidth)
      for (const part of wrapped) {
        if (y + lineHeight > bodyMaxY) {
          await flush()
          if (pages.length >= 30) break
          ;({ canvas, context } = newPage())
          firstPage = false
          y = theme.paddingTop
        }
        drawAlignedLine(context, part, y, theme.bodyAlign, paddingX)
        y += lineHeight
      }
      context.fillStyle = theme.text
      context.font = bodyFont(theme)
      continue
    }
    context.font = bodyFont(theme)
    const wrapped = wrapText(context, sourceLine.text, contentWidth)
    const lineHeight = Math.max(24, Math.round(theme.bodySize * 1.55))
    for (const part of wrapped) {
      if (y + lineHeight > bodyMaxY) {
        await flush()
        if (pages.length >= 30) break
        ;({ canvas, context } = newPage())
        firstPage = false
        y = theme.paddingTop
      }
      drawAlignedLine(context, part, y, theme.bodyAlign, paddingX)
      y += lineHeight
    }
  }
  if (pages.length < 30) await flush()
  return pages
}
