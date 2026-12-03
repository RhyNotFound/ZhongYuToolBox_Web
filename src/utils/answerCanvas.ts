/**
 * 把 AI 回答直接渲染成笔记单页画布尺寸（2880×1800）的图片页。
 * 页面不输出“答：/Reply:”等标题，只放回答正文；右下角加 DeepSeek 图标与字样。
 */
import type { PdfPageImage } from './pdf'
import { answerPlainText } from './noteAssistant'
import { NOTE_CANVAS } from './noteCanvas'

const PAGE_WIDTH = NOTE_CANVAS.width
const PAGE_HEIGHT = NOTE_CANVAS.height
const MARGIN_X = 180
const MARGIN_TOP = 120
const MARGIN_BOTTOM = 120
const BODY_FONT = '52px "Microsoft YaHei", "Segoe UI", "PingFang SC", sans-serif'
const META_FONT = '30px "Segoe UI", "Microsoft YaHei", sans-serif'
const BRAND_FONT = '600 30px "Segoe UI", "Microsoft YaHei", sans-serif'
const LINE_HEIGHT = 80
const BRAND_COLOR = '#5786FE'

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

export function drawDeepSeekBrand(context: CanvasRenderingContext2D, icon: HTMLImageElement | null) {
  const label = 'deepseek'
  const footerY = PAGE_HEIGHT - 56
  context.fillStyle = '#69606f'
  context.font = META_FONT
  context.fillText('AI 生成 · 请核对答案', MARGIN_X, footerY)

  context.font = BRAND_FONT
  const textWidth = context.measureText(label).width
  const right = PAGE_WIDTH - MARGIN_X
  const textX = right - textWidth
  const iconSize = 34
  const iconX = textX - iconSize - 12
  if (icon) {
    context.drawImage(icon, iconX, footerY - iconSize + 8, iconSize, iconSize)
  } else {
    context.fillStyle = BRAND_COLOR
    context.beginPath()
    context.roundRect(iconX, footerY - iconSize + 8, iconSize, iconSize, 8)
    context.fill()
    context.fillStyle = '#ffffff'
    context.font = '600 17px "Segoe UI", sans-serif'
    context.fillText('DS', iconX + 6, footerY - 8)
    context.font = BRAND_FONT
  }
  context.fillStyle = BRAND_COLOR
  context.fillText(label, textX, footerY)
}

function wrapText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) {
      lines.push('')
      continue
    }
    // 中文按字、英文按词；超长英文串再按字符拆开。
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

export async function renderAnswerImages(answer: string): Promise<PdfPageImage[]> {
  if (typeof document === 'undefined') throw new Error('当前环境不支持画布渲染')
  const text = answerPlainText(answer)
  if (!text) throw new Error('AI 回答为空')
  const icon = await loadDeepSeekIcon()
  const pages: PdfPageImage[] = []

  const newPage = () => {
    const canvas = document.createElement('canvas')
    canvas.width = PAGE_WIDTH
    canvas.height = PAGE_HEIGHT
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建绘图上下文')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    context.fillStyle = '#29242d'
    context.font = BODY_FONT
    return { canvas, context }
  }

  let { canvas, context } = newPage()
  let y = MARGIN_TOP
  const maxY = PAGE_HEIGHT - MARGIN_BOTTOM

  const flush = async () => {
    drawDeepSeekBrand(context, icon)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.92))
    if (!blob) throw new Error('回答图片生成失败')
    pages.push({ pageNum: pages.length + 1, blob, url: URL.createObjectURL(blob) })
  }

  for (const line of wrapText(context, text, PAGE_WIDTH - MARGIN_X * 2)) {
    if (y + LINE_HEIGHT > maxY) {
      await flush()
      if (pages.length >= 30) break
      ;({ canvas, context } = newPage())
      y = MARGIN_TOP
    }
    if (line) context.fillText(line, MARGIN_X, y)
    y += LINE_HEIGHT
  }
  if (pages.length < 30) await flush()
  return pages
}
