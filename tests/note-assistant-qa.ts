import {
  FAILED_PREFIX,
  PROCESSING_PREFIX,
  READ_PREFIX,
  answerPlainText,
  answerLines,
  buildAnswerTitle,
  extractChatText,
  isPendingCommandTitle,
  isQuestionTitle,
  normalizeChatEndpoint,
  parseCommand,
  questionFromTitle,
  withStatusPrefix
} from '../src/utils/noteAssistant.ts'

type Check = (ok: boolean, message: string) => void

/** 笔记助手协议回归：只测纯函数，不访问学校接口、不写入真实笔记。 */
export async function noteAssistantQa(check: Check) {
  check(isQuestionTitle('/ds 这道题怎么做'), '笔记助手：识别 /ds 提问')
  check(isQuestionTitle('/DS 这道题怎么做'), '笔记助手：/ds 不区分大小写')
  check(isQuestionTitle('/DeepSeek 旧版提问'), '笔记助手：兼容旧版 /DeepSeek 提问')
  check(questionFromTitle('/ds 114 这道题怎么做') === '这道题怎么做', '笔记助手：提取编号后的提问')
  check(questionFromTitle('/ds') === '', '笔记助手：只有前缀时问题为空')
  check(parseCommand('/ds 114 问题')?.conversationId === 114, '笔记助手：解析会话编号 114')
  check(parseCommand('/ds 问题')?.conversationId === 1, '笔记助手：缺省会话编号为 1')
  check(parseCommand('/ds 114 del')?.type === 'delete' && parseCommand('/ds 114 del')?.conversationId === 114, '笔记助手：解析删除会话')
  check(parseCommand('/money')?.type === 'money', '笔记助手：解析 /money')
  check(!parseCommand('/math y=x^2'), '笔记助手：不再识别已移除的 /math')
  check(!isQuestionTitle('Processing/ds 问题') && !isQuestionTitle('Processed/ds 问题') && !isQuestionTitle('Failed/ds 问题'), '笔记助手：跳过新状态前缀')
  check(!isQuestionTitle('[处理中] /ds 问题') && !isQuestionTitle('[已读] /ds 问题') && !isQuestionTitle('[失败] /ds 问题'), '笔记助手：兼容跳过旧状态前缀')
  check(!isQuestionTitle('普通笔记 /ds 问题'), '笔记助手：只匹配标题开头')
  check(isPendingCommandTitle('/money') && isPendingCommandTitle('/ds 114 问题'), '笔记助手：待处理命令包含提问/余额')
  check(withStatusPrefix('/ds 问题', PROCESSING_PREFIX) === 'Processing/ds 问题', '笔记助手：加 Processing 前缀且无空格')
  check(withStatusPrefix('Processing/ds 问题', PROCESSING_PREFIX) === 'Processing/ds 问题', '笔记助手：不重复加前缀')
  check(withStatusPrefix('/ds 问题', READ_PREFIX) === 'Processed/ds 问题' && withStatusPrefix('/ds 问题', FAILED_PREFIX) === 'Failed/ds 问题', '笔记助手：Processed 与 Failed 前缀')
  check(buildAnswerTitle('/ds 114 这道题怎么做') === 'Reply: 这道题怎么做', '笔记助手：回答笔记标题使用 Reply: 前缀')
  check(buildAnswerTitle('/ds 这是一个非常非常长的问题'.repeat(4)).length <= 49, '笔记助手：回答标题限制长度')
  check(normalizeChatEndpoint('http://127.0.0.1:11434/v1') === 'http://127.0.0.1:11434/v1/chat/completions', '笔记助手：补全 /chat/completions')
  check(normalizeChatEndpoint('https://api.example.com/v1/chat/completions') === 'https://api.example.com/v1/chat/completions', '笔记助手：保留完整接口地址')
  check(extractChatText({ choices: [{ message: { content: '回答' } }] }) === '回答', '笔记助手：解析字符串回答')
  check(extractChatText({ choices: [{ message: { content: [{ type: 'text', text: '分段' }, { text: '回答' }] } }] }) === '分段回答', '笔记助手：解析分段回答')
  check(answerPlainText('**加粗**\n\n- 第一项\n- 第二项') === '加粗\n\n• 第一项\n• 第二项', '笔记助手：Markdown 转纯文本')
  check(answerPlainText('```js\ncode\n```') === 'code', '笔记助手：移除代码围栏')
  check(answerPlainText('H_2SO_4 与 x^2') === 'H₂SO₄ 与 x²', '笔记助手：化学式/幂次转为上下标')
  check(answerPlainText('a_{n+1}') === 'aₙ₊₁', '笔记助手：花括号下标')
  const structured = answerLines('# 小标题\n正文')
  check(structured.length === 2 && structured[0].heading && structured[0].text === '小标题' && !structured[1].heading, '笔记助手：保留正文小标题标记')
  const boldStructured = answerLines('**一、小标题**\n正文')
  check(boldStructured[0].heading && boldStructured[0].text === '一、小标题', '笔记助手：整行粗体作为小标题')
  check(answerPlainText('\\frac{1}{2}') === '(1)/(2)', '笔记助手：转换 LaTeX 分数')
  check(answerPlainText('\\frac{x^{2}}{2}') === '(x²)/(2)', '笔记助手：转换嵌套 LaTeX 分数')
  check(answerPlainText('\\sqrt{3}') === '√(3)', '笔记助手：转换 LaTeX 根号')
  check(answerPlainText('\\ce{H2SO4}') === 'H₂SO₄', '笔记助手：转换化学式命令')
  check(answerPlainText('\\alpha + \\beta') === 'α + β', '笔记助手：转换希腊字母')
  check(answerPlainText('\\overline{AB}') === 'AB', '笔记助手：转换 LaTeX 上划线')
  check(answerPlainText('x^{2}') === 'x²', '笔记助手：转换花括号上标')
}
