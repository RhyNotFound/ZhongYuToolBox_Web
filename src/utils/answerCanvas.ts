/**
 * 把 AI 回答渲染成笔记单页画布尺寸（2880×1800）的图片页，
 * 复用现有 PDF/图片笔记上传链路。中文字体使用系统字体。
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
const HEADING_FONT = '68px "Microsoft YaHei", "Segoe UI", sans-serif'
const META_FONT = '30px "Segoe UI", "Microsoft YaHei", sans-serif'
const LINE_HEIGHT = 80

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

function drawPageHeader(
  context: CanvasRenderingContext2D,
  title: string,
  pageNumber: number
): number {
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
  context.fillStyle = '#705776'
  context.font = META_FONT
  context.fillText(pageNumber === 1 ? 'AI 笔记助手' : 'AI 笔记助手（续）', MARGIN_X, 74)
  context.fillStyle = '#29242d'
  context.font = HEADING_FONT
  const titleLines = wrapText(context, title, PAGE_WIDTH - MARGIN_X * 2).slice(0, 2)
  let y = MARGIN_TOP
  for (const line of titleLines) {
    context.fillText(line, MARGIN_X, y)
    y += 84
  }
  context.strokeStyle = '#ddd7df'
  context.beginPath()
  context.moveTo(MARGIN_X, y + 12)
  context.lineTo(PAGE_WIDTH - MARGIN_X, y + 12)
  context.stroke()
  return y + 64
}

export async function renderAnswerImages(answer: string, questionTitle: string): Promise<PdfPageImage[]> {
  if (typeof document === 'undefined') throw new Error('当前环境不支持画布渲染')
  const text = answerPlainText(answer)
  if (!text) throw new Error('AI 回答为空')
  const pages: PdfPageImage[] = []
  let canvas = document.createElement('canvas')
  canvas.width = PAGE_WIDTH
  canvas.height = PAGE_HEIGHT
  let context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建绘图上下文')
  let y = drawPageHeader(context, '答：' + questionTitle.replace(/^\/DeepSeek\s*/i, '').trim(), 1)
  const maxY = PAGE_HEIGHT - MARGIN_BOTTOM
  let pageNumber = 1

  const flush = async () => {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.92))
    if (!blob) throw new Error('回答图片生成失败')
    pages.push({ pageNum: pages.length + 1, blob, url: URL.createObjectURL(blob) })
  }

  context.fillStyle = '#29242d'
  context.font = BODY_FONT
  for (const line of wrapText(context, text, PAGE_WIDTH - MARGIN_X * 2)) {
    if (y + LINE_HEIGHT > maxY) {
      await flush()
      if (pages.length >= 30) break
      pageNumber++
      canvas = document.createElement('canvas')
      canvas.width = PAGE_WIDTH
      canvas.height = PAGE_HEIGHT
      context = canvas.getContext('2d')!
      y = drawPageHeader(context, '答：' + questionTitle.replace(/^\/DeepSeek\s*/i, '').trim(), pageNumber)
      context.fillStyle = '#29242d'
      context.font = BODY_FONT
    }
    if (line) context.fillText(line, MARGIN_X, y)
    y += LINE_HEIGHT
  }
  if (pages.length < 30) await flush()

  context.fillStyle = '#69606f'
  context.font = META_FONT
  context.fillText('由本机 AI 笔记助手生成 · 请核对答案', MARGIN_X, PAGE_HEIGHT - 56)
  // 最后一页的页脚在 flush 前绘制；重新生成最后一页以避免页脚缺失。
  if (pages.length) {
    const last = pages[pages.length - 1]
    if (last.url) URL.revokeObjectURL(last.url)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.92))
    if (blob) pages[pages.length - 1] = { pageNum: pages.length, blob, url: URL.createObjectURL(blob) }
  }
  return pages
}
