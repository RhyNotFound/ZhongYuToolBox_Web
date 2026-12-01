import {
  FAILED_PREFIX,
  PROCESSING_PREFIX,
  READ_PREFIX,
  answerPlainText,
  buildAnswerTitle,
  extractChatText,
  isQuestionTitle,
  normalizeChatEndpoint,
  questionFromTitle,
  withStatusPrefix
} from '../src/utils/noteAssistant.ts'

type Check = (ok: boolean, message: string) => void

/** 笔记助手协议回归：只测纯函数，不访问学校接口、不写入真实笔记。 */
export async function noteAssistantQa(check: Check) {
  check(isQuestionTitle('/DeepSeek 这道题怎么做'), '笔记助手：识别 /DeepSeek 提问')
  check(isQuestionTitle('/deepseek'), '笔记助手：前缀不区分大小写')
  check(questionFromTitle('/DeepSeek 这道题怎么做') === '这道题怎么做', '笔记助手：提取标题中的问题')
  check(questionFromTitle('/DeepSeek') === '', '笔记助手：只有前缀时问题为空')
  check(!isQuestionTitle('[处理中] /DeepSeek 问题') && !isQuestionTitle('[已读] /DeepSeek 问题') && !isQuestionTitle('[失败] /DeepSeek 问题'), '笔记助手：跳过处理中、已读、失败')
  check(!isQuestionTitle('普通笔记 /DeepSeek 问题'), '笔记助手：只匹配标题开头')
  check(withStatusPrefix('/DeepSeek 问题', PROCESSING_PREFIX) === '[处理中] /DeepSeek 问题', '笔记助手：加处理中前缀')
  check(withStatusPrefix('[处理中] /DeepSeek 问题', PROCESSING_PREFIX) === '[处理中] /DeepSeek 问题', '笔记助手：不重复加前缀')
  check(withStatusPrefix('/DeepSeek 问题', READ_PREFIX) === '[已读] /DeepSeek 问题' && withStatusPrefix('/DeepSeek 问题', FAILED_PREFIX) === '[失败] /DeepSeek 问题', '笔记助手：已读与失败前缀')
  check(buildAnswerTitle('/DeepSeek 这道题怎么做') === 'Reply: 这道题怎么做', '笔记助手：回答笔记标题使用 Reply: 前缀且不带 /DeepSeek')
  check(buildAnswerTitle('/DeepSeek 这是一个非常非常长的问题'.repeat(4)).length <= 49, '笔记助手：回答标题限制长度')
  check(normalizeChatEndpoint('http://127.0.0.1:11434/v1') === 'http://127.0.0.1:11434/v1/chat/completions', '笔记助手：补全 /chat/completions')
  check(normalizeChatEndpoint('https://api.example.com/v1/chat/completions') === 'https://api.example.com/v1/chat/completions', '笔记助手：保留完整接口地址')
  check(extractChatText({ choices: [{ message: { content: '回答' } }] }) === '回答', '笔记助手：解析字符串回答')
  check(extractChatText({ choices: [{ message: { content: [{ type: 'text', text: '分段' }, { text: '回答' }] } }] }) === '分段回答', '笔记助手：解析分段回答')
  check(answerPlainText('**加粗**\n\n- 第一项\n- 第二项') === '加粗\n\n• 第一项\n• 第二项', '笔记助手：Markdown 转纯文本')
  check(answerPlainText('```js\ncode\n```') === 'code', '笔记助手：移除代码围栏')
}
