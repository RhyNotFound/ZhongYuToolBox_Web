import { reactive, watch } from 'vue'
import {
  DEFAULT_ANSWER_THEME,
  loadAnswerTheme,
  saveAnswerTheme,
  type AnswerTheme
} from '@/utils/answerTheme'

/** 自定义主题页与回答渲染共享的回答页主题。 */
export const answerTheme = reactive<AnswerTheme>(loadAnswerTheme())

watch(answerTheme, value => saveAnswerTheme(value), { deep: true })

export function resetAnswerTheme(): void {
  Object.assign(answerTheme, DEFAULT_ANSWER_THEME)
  saveAnswerTheme(answerTheme)
}
