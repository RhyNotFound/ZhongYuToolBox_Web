import { compileExpression } from '../src/utils/functionPlot.ts'

type Check = (ok: boolean, message: string) => void

/** /math 表达式解析回归：不依赖浏览器画布。 */
export async function functionPlotQa(check: Check) {
  check(Math.abs(compileExpression('y=x^2')(3) - 9) < 1e-9, '绘图：解析 y=x^2')
  check(Math.abs(compileExpression('sin(pi/2)')(0) - 1) < 1e-9, '绘图：解析 sin(pi/2)')
  check(Math.abs(compileExpression('2x+1')(4) - 9) < 1e-9, '绘图：支持隐式乘法 2x')
  check(Math.abs(compileExpression('1/x')(2) - 0.5) < 1e-9, '绘图：解析除法')
  let invalid = false
  try { compileExpression('x+') } catch { invalid = true }
  check(invalid, '绘图：拒绝不完整表达式')
  let unknown = false
  try { compileExpression('foo(x)') } catch { unknown = true }
  check(unknown, '绘图：拒绝未知函数')
}
