/**
 * 轻量函数表达式解析与绘图。用于 /math 命令，不执行任意 JavaScript。
 * 支持 + - * / ^、括号、x、pi/e 和常用三角函数/对数/开方。
 */
import type { PdfPageImage } from './pdf'
import { NOTE_CANVAS } from './noteCanvas'
import { drawDeepSeekBrand, loadDeepSeekIcon } from './answerCanvas'
import { applySubSuperscripts } from './noteAssistant'

const W = NOTE_CANVAS.width
const H = NOTE_CANVAS.height
const LEFT = 220
const RIGHT = 160
const TOP = 210
const BOTTOM = 230
const PLOT_W = W - LEFT - RIGHT
const PLOT_H = H - TOP - BOTTOM

type Token = { type: 'num' | 'id' | 'op' | 'lparen' | 'rparen' | 'comma'; value: string }

function tokenize(source: string): Token[] {
  const text = String(source || '')
    .replace(/π/g, 'pi')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '')
  const tokens: Token[] = []
  let i = 0
  while (i < text.length) {
    const char = text[i]
    if (/[0-9.]/.test(char)) {
      let value = ''
      while (i < text.length && /[0-9.]/.test(text[i])) value += text[i++]
      if (!Number.isFinite(Number(value))) throw new Error('数字格式错误：' + value)
      tokens.push({ type: 'num', value })
      continue
    }
    if (/[a-zA-Z_]/.test(char)) {
      let value = ''
      while (i < text.length && /[a-zA-Z_0-9]/.test(text[i])) value += text[i++]
      tokens.push({ type: 'id', value: value.toLowerCase() })
      continue
    }
    if ('+-*/^'.includes(char)) {
      tokens.push({ type: 'op', value: char })
      i++
      continue
    }
    if (char === '(') { tokens.push({ type: 'lparen', value: char }); i++; continue }
    if (char === ')') { tokens.push({ type: 'rparen', value: char }); i++; continue }
    if (char === ',') { tokens.push({ type: 'comma', value: char }); i++; continue }
    throw new Error('表达式包含不支持的字符：' + char)
  }
  return tokens
}

class ExpressionParser {
  private index = 0
  private readonly tokens: Token[]

  constructor(tokens: Token[]) {
    this.tokens = tokens
  }

  parse(): (x: number) => number {
    const fn = this.expression()
    if (this.index < this.tokens.length) {
      throw new Error('表达式末尾有多余内容：' + this.tokens[this.index].value)
    }
    return fn
  }

  private peek(): Token | undefined { return this.tokens[this.index] }
  private eat(type?: Token['type'], value?: string): Token | undefined {
    const token = this.peek()
    if (!token) return undefined
    if (type && token.type !== type) return undefined
    if (value && token.value !== value) return undefined
    this.index++
    return token
  }

  private expression(): (x: number) => number {
    let left = this.term()
    for (;;) {
      const token = this.peek()
      if (!token || token.type !== 'op' || (token.value !== '+' && token.value !== '-')) break
      this.index++
      const right = this.term()
      const prev = left
      left = token.value === '+' ? x => prev(x) + right(x) : x => prev(x) - right(x)
    }
    return left
  }

  private startsPrimary(): boolean {
    const token = this.peek()
    return !!token && (token.type === 'num' || token.type === 'id' || token.type === 'lparen')
  }

  private term(): (x: number) => number {
    let left = this.unary()
    for (;;) {
      const token = this.peek()
      if (token?.type === 'op' && (token.value === '*' || token.value === '/')) {
        this.index++
        const right = this.unary()
        const prev = left
        left = token.value === '*' ? x => prev(x) * right(x) : x => prev(x) / right(x)
        continue
      }
      // 支持 2x、3(x+1) 这类隐式乘法。
      if (this.startsPrimary()) {
        const right = this.unary()
        const prev = left
        left = x => prev(x) * right(x)
        continue
      }
      break
    }
    return left
  }

  private unary(): (x: number) => number {
    const token = this.peek()
    if (token?.type === 'op' && (token.value === '+' || token.value === '-')) {
      this.index++
      const value = this.unary()
      return token.value === '-' ? x => -value(x) : value
    }
    return this.power()
  }

  private power(): (x: number) => number {
    const base = this.primary()
    const token = this.peek()
    if (token?.type === 'op' && token.value === '^') {
      this.index++
      const exponent = this.unary()
      return x => Math.pow(base(x), exponent(x))
    }
    return base
  }

  private primary(): (x: number) => number {
    const token = this.peek()
    if (!token) throw new Error('表达式不完整')
    if (token.type === 'num') {
      this.index++
      const value = Number(token.value)
      return () => value
    }
    if (token.type === 'lparen') {
      this.index++
      const value = this.expression()
      if (!this.eat('rparen')) throw new Error('缺少右括号')
      return value
    }
    if (token.type === 'id') {
      this.index++
      const name = token.value
      if (name === 'x') return x => x
      if (name === 'pi') return () => Math.PI
      if (name === 'e') return () => Math.E
      if (this.peek()?.type === 'lparen') {
        this.index++
        const args: Array<(x: number) => number> = []
        if (this.peek()?.type !== 'rparen') {
          args.push(this.expression())
          while (this.eat('comma')) args.push(this.expression())
        }
        if (!this.eat('rparen')) throw new Error('函数缺少右括号')
        return this.functionCall(name, args)
      }
      throw new Error('不认识的变量或函数：' + name)
    }
    throw new Error('表达式语法错误：' + token.value)
  }

  private functionCall(name: string, args: Array<(x: number) => number>): (x: number) => number {
    const unaryFns: Record<string, (value: number) => number> = {
      sin: Math.sin, cos: Math.cos, tan: Math.tan,
      asin: Math.asin, acos: Math.acos, atan: Math.atan,
      sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log,
      log10: Math.log10, exp: Math.exp, floor: Math.floor, ceil: Math.ceil
    }
    const fn = unaryFns[name]
    if (!fn) throw new Error('不支持的函数：' + name)
    if (args.length !== 1) throw new Error(name + ' 需要 1 个参数')
    return x => fn(args[0](x))
  }
}

/** 把表达式编译成纯函数；不做 eval / new Function。 */
export function compileExpression(source: string): (x: number) => number {
  let expr = String(source || '').trim()
  expr = expr.replace(/^\s*y\s*=/i, '').trim()
  if (!expr) throw new Error('请填写函数表达式，例如 y=x^2')
  if (expr.length > 500) throw new Error('函数表达式过长')
  return new ExpressionParser(tokenize(expr)).parse()
}

function niceStep(range: number): number {
  const raw = range / 10
  const power = Math.pow(10, Math.floor(Math.log10(raw)))
  const normalized = raw / power
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return step * power
}

/** 绘制函数图像为一张 2880×1800 笔记页。 */
export async function renderFunctionPlot(expression: string): Promise<PdfPageImage> {
  if (typeof document === 'undefined') throw new Error('当前环境不支持画布渲染')
  const fn = compileExpression(expression)
  const icon = await loadDeepSeekIcon()
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建绘图上下文')

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, W, H)
  context.fillStyle = '#29242d'
  context.font = '64px "Microsoft YaHei", "Segoe UI", sans-serif'
  const label = 'y = ' + applySubSuperscripts(String(expression || '').replace(/^\s*y\s*=/i, '').trim())
  context.fillText(label.slice(0, 80), LEFT, 120)
  context.fillStyle = '#69606f'
  context.font = '30px "Segoe UI", "Microsoft YaHei", sans-serif'
  context.fillText('函数图像 · 由 AI 笔记助手绘制', LEFT, 170)

  const xMin = -10
  const xMax = 10
  const values: number[] = []
  const samples = 1600
  const points: Array<{ x: number; y: number }> = []
  for (let i = 0; i <= samples; i++) {
    const x = xMin + (xMax - xMin) * i / samples
    let y = NaN
    try { y = fn(x) } catch { y = NaN }
    points.push({ x, y })
    if (Number.isFinite(y) && Math.abs(y) < 1e7) values.push(y)
  }
  if (!values.length) throw new Error('该函数在 -10 到 10 内没有可绘制的值')
  values.sort((a, b) => a - b)
  let yMin = values[Math.floor(values.length * 0.02)]
  let yMax = values[Math.floor(values.length * 0.98)]
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) { yMin = -1; yMax = 1 }
  if (Math.abs(yMax - yMin) < 1e-9) { yMin -= 1; yMax += 1 }
  const pad = (yMax - yMin) * 0.12
  yMin -= pad
  yMax += pad
  yMin = Math.min(yMin, 0)
  yMax = Math.max(yMax, 0)
  if (yMax - yMin < 1e-9) { yMin = -1; yMax = 1 }

  const toX = (x: number) => LEFT + (x - xMin) / (xMax - xMin) * PLOT_W
  const toY = (y: number) => TOP + (yMax - y) / (yMax - yMin) * PLOT_H

  const xStep = niceStep(xMax - xMin)
  const yStep = niceStep(yMax - yMin)
  context.strokeStyle = '#ece8f0'
  context.lineWidth = 1
  context.beginPath()
  for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax; x += xStep) {
    const px = toX(x)
    context.moveTo(px, TOP)
    context.lineTo(px, TOP + PLOT_H)
  }
  for (let y = Math.ceil(yMin / yStep) * yStep; y <= yMax; y += yStep) {
    const py = toY(y)
    context.moveTo(LEFT, py)
    context.lineTo(LEFT + PLOT_W, py)
  }
  context.stroke()

  context.strokeStyle = '#a79caf'
  context.lineWidth = 2
  context.beginPath()
  if (yMin <= 0 && yMax >= 0) {
    const py = toY(0)
    context.moveTo(LEFT, py)
    context.lineTo(LEFT + PLOT_W, py)
  }
  if (xMin <= 0 && xMax >= 0) {
    const px = toX(0)
    context.moveTo(px, TOP)
    context.lineTo(px, TOP + PLOT_H)
  }
  context.stroke()

  context.fillStyle = '#69606f'
  context.font = '24px "Segoe UI", sans-serif'
  context.textAlign = 'center'
  for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax; x += xStep) {
    if (Math.abs(x) < 1e-9) continue
    context.fillText(String(Number(x.toFixed(4))), toX(x), TOP + PLOT_H + 38)
  }
  context.textAlign = 'right'
  for (let y = Math.ceil(yMin / yStep) * yStep; y <= yMax; y += yStep) {
    if (Math.abs(y) < 1e-9) continue
    context.fillText(String(Number(y.toFixed(4))), LEFT - 18, toY(y) + 8)
  }
  context.textAlign = 'left'

  context.strokeStyle = '#4D6BFE'
  context.lineWidth = 6
  context.lineJoin = 'round'
  context.beginPath()
  let penDown = false
  let previousY = NaN
  for (const point of points) {
    if (!Number.isFinite(point.y) || Math.abs(point.y) > 1e6) { penDown = false; previousY = NaN; continue }
    const px = toX(point.x)
    const py = toY(point.y)
    if (!penDown || !Number.isFinite(previousY) || Math.abs(py - previousY) > PLOT_H * 1.5) {
      context.moveTo(px, py)
      penDown = true
    } else {
      context.lineTo(px, py)
    }
    previousY = py
  }
  context.stroke()

  drawDeepSeekBrand(context, icon)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.92))
  if (!blob) throw new Error('函数图像生成失败')
  return { pageNum: 1, blob, url: URL.createObjectURL(blob) }
}
