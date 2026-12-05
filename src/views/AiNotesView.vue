<template>
  <div class="assistant-page">
    <el-alert type="warning" :closable="false" show-icon class="mb">
      AI 笔记助手只在应用打开期间运行；它会读取指定文件夹中的图片/PDF 提问笔记，并新建回答笔记。API Key 只保存在本机，提问页面会发送到你配置的 AI 接口，请勿放入姓名、学号等敏感信息。
    </el-alert>

    <el-card class="block" header="运行状态">
      <div class="toggle-row">
        <div>
          <div class="toggle-title">
            启用 AI 笔记助手
            <el-tag v-if="assistantStatus.running" type="success" size="small" effect="plain">运行中</el-tag>
            <el-tag v-else type="info" size="small" effect="plain">未运行</el-tag>
          </div>
          <p class="muted">应用打开时每隔一段时间检查一次指定文件夹，处理完的提问会改名为「Processed」。</p>
        </div>
        <el-switch v-model="assistantConfig.enabled" size="large" aria-label="启用 AI 笔记助手" @change="onToggle" />
      </div>

      <el-form label-position="top" class="mt">
        <div class="form-grid">
          <el-form-item label="提问文件夹">
            <div class="row">
              <el-select v-model="assistantConfig.folderId" filterable placeholder="选择云笔记文件夹" :loading="foldersLoading" class="grow">
                <el-option v-for="folder in folders" :key="folder.fileId" :label="folder.fileName" :value="folder.fileId" />
              </el-select>
              <el-button :icon="Refresh" :loading="foldersLoading" @click="loadFolders">刷新</el-button>
            </div>
            <div class="hint">
              <span>默认使用名为「{{ assistantConfig.folderName }}」的文件夹。</span>
              <el-button link type="primary" @click="bindByName">按名称查找</el-button>
            </div>
          </el-form-item>
          <el-form-item label="检查间隔（秒）">
            <div class="field-block">
              <el-input-number v-model="assistantConfig.intervalSec" :min="10" :max="300" :step="10" controls-position="right" style="width: 100%" />
              <div class="hint">建议 30–120 秒，过短可能触发学校接口风控。</div>
            </div>
          </el-form-item>
        </div>
      </el-form>

      <div class="status-row">
        <span>待处理 <b>{{ assistantStatus.queueCount }}</b></span>
        <span>处理中 <b>{{ assistantStatus.processingCount }}</b></span>
        <span>已检查 <b>{{ assistantStatus.checks }}</b> 次</span>
        <span>最近检查 <b>{{ assistantStatus.lastPollAt || '—' }}</b></span>
      </div>
      <p v-if="assistantStatus.lastError" class="error-text">{{ assistantStatus.lastError }}</p>

      <div class="actions">
        <el-button type="primary" :loading="assistantStatus.polling" @click="checkNow">立即检查</el-button>
        <el-button :loading="testing" @click="testConnection">测试 AI 连接</el-button>
        <el-button :icon="RefreshLeft" @click="resetState">清除本地处理记录</el-button>
      </div>
    </el-card>

    <el-card class="block" header="AI 接口（OpenAI 兼容）">
      <el-form label-position="top">
        <el-form-item label="Chat Completions 地址">
          <el-input v-model="assistantConfig.apiUrl" placeholder="例如 http://127.0.0.1:11434/v1/chat/completions" spellcheck="false" />
          <div class="hint">必须支持浏览器跨域访问；本地网关、Ollama、LM Studio 等通常可用。也可以填完整地址。</div>
        </el-form-item>
        <div class="form-grid">
          <el-form-item label="API Key">
            <el-input v-model="assistantConfig.apiKey" type="password" show-password autocomplete="off" placeholder="可留空（本地无鉴权接口）" />
          </el-form-item>
          <el-form-item label="模型名称">
            <el-input v-model="assistantConfig.model" placeholder="例如 deepseek-chat / qwen-vl-max" spellcheck="false" />
          </el-form-item>
        </div>
        <el-form-item label="发送笔记页面图片（需要视觉模型）">
          <el-switch v-model="assistantConfig.vision" />
          <span class="muted inline">开启后会把提问笔记的页面截图作为图片输入；关闭时只能根据标题文字回答。</span>
        </el-form-item>
        <el-form-item label="系统提示词（可选）">
          <el-input v-model="assistantConfig.systemPrompt" type="textarea" :rows="4" placeholder="留空使用默认提示词：用简体中文回答，先结论后步骤，不超过 1200 字。" />
        </el-form-item>
        <div class="actions">
          <el-button type="primary" @click="save">保存设置</el-button>
        </div>
      </el-form>
    </el-card>

    <el-card class="block" header="使用方式">
      <ol class="steps">
        <li>在云笔记中新建一个文件夹（默认名称「DeepSeek」），把提问笔记放进这个文件夹。</li>
        <li>提问笔记使用图片或 PDF 笔记，标题以 <code>/ds</code> 开头，例如：<code>/ds 114 这道题的第二步为什么这样做</code>。编号范围 1–256，缺省为 1；同一编号会保留上下文。</li>
        <li>如果标题不足以描述问题，请把题目页面和补充说明放在笔记页面里，并开启「发送笔记页面图片」。</li>
        <li>助手每 {{ assistantConfig.intervalSec }} 秒检查一次：先把标题改为 <code>Processing/ds ...</code>，调用 AI 后在「DeepSeek/编号」子文件夹新建一条 <code>Reply: ...</code> 图片笔记（提问页在前、回答页在后），再把原笔记改为 <code>Processed/ds ...</code>。</li>
        <li>删除会话：<code>/ds 114 del</code>；查询余额与用量：<code>/money</code>。</li>
        <li>失败会标记为 <code>Failed/ds ...</code>；把标题改回 <code>/ds ...</code> 可以重新尝试。</li>
      </ol>
      <p class="muted">回答笔记标题使用 Reply: 前缀，不会以 /ds 或 /DeepSeek 开头，因此不会被再次处理。应用关闭后助手停止工作。新回答使用 2200×1309 笔记画布，旧回答笔记不会自动改变。</p>
    </el-card>

    <el-card class="block" header="运行日志">
      <div v-if="!assistantLogs.length" class="muted">暂无日志。</div>
      <div v-for="(item, index) in assistantLogs" :key="index" class="log-line" :class="'is-' + item.level">
        <span class="log-time">{{ item.time }}</span>
        <span>{{ item.message }}</span>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, RefreshLeft } from '@element-plus/icons-vue'
import { getNotesByParentId, type NoteItem } from '@/api/note'
import {
  assistantConfig,
  assistantLogs,
  assistantStatus,
  clearAssistantState,
  loadAssistantConfig,
  runNoteAssistantNow,
  saveAssistantConfig,
  startNoteAssistant,
  testAiConnection
} from '@/composables/useNoteAssistant'
import { formatError } from '@/utils/errorText'

const folders = ref<NoteItem[]>([])
const foldersLoading = ref(false)
const testing = ref(false)

async function loadFolders() {
  foldersLoading.value = true
  try {
    const root = await getNotesByParentId('0')
    folders.value = root.filter(item => item.type === 0)
    if (assistantConfig.folderId && !folders.value.some(item => item.fileId === assistantConfig.folderId)) {
      assistantConfig.folderId = ''
    }
    if (!assistantConfig.folderId) {
      const found = folders.value.find(item => String(item.fileName || '').trim() === assistantConfig.folderName.trim())
      if (found) assistantConfig.folderId = found.fileId
    }
  } catch (error) {
    ElMessage.error(formatError(error))
  } finally {
    foldersLoading.value = false
  }
}

function bindByName() {
  const found = folders.value.find(item => String(item.fileName || '').trim() === assistantConfig.folderName.trim())
  if (!found) {
    ElMessage.warning('未找到名为「' + assistantConfig.folderName + '」的文件夹，请先在云笔记中创建')
    return
  }
  assistantConfig.folderId = found.fileId
  ElMessage.success('已选择文件夹：' + found.fileName)
}

function save() {
  if (assistantConfig.enabled && (!assistantConfig.apiUrl.trim() || !assistantConfig.model.trim())) {
    ElMessage.warning('启用前请填写 AI 接口地址和模型名称')
    return
  }
  if (assistantConfig.enabled && !assistantConfig.folderId) {
    ElMessage.warning('请选择提问文件夹')
    return
  }
  saveAssistantConfig(true)
  ElMessage.success('设置已保存，助手会按新配置运行')
}

function onToggle(value: string | number | boolean) {
  if (Boolean(value)) {
    if (!assistantConfig.apiUrl.trim() || !assistantConfig.model.trim()) {
      assistantConfig.enabled = false
      ElMessage.warning('请先填写 AI 接口地址和模型名称')
      return
    }
    if (!assistantConfig.folderId) {
      assistantConfig.enabled = false
      ElMessage.warning('请先选择提问文件夹')
      return
    }
  }
  saveAssistantConfig(true)
  ElMessage.success(Boolean(value) ? 'AI 笔记助手已启动' : 'AI 笔记助手已停止')
}

async function checkNow() {
  if (!assistantConfig.enabled) {
    ElMessage.warning('请先启用助手并保存设置')
    return
  }
  await runNoteAssistantNow()
}

async function testConnection() {
  testing.value = true
  try {
    const reply = await testAiConnection()
    ElMessage.success('连接正常：' + reply)
  } catch (error) {
    ElMessage.error('连接失败：' + formatError(error))
  } finally {
    testing.value = false
  }
}

function resetState() {
  clearAssistantState()
  ElMessage.success('已清除本地处理记录；云端笔记不会变化')
}

onMounted(() => {
  loadAssistantConfig()
  if (assistantConfig.enabled) startNoteAssistant()
  loadFolders()
})
</script>

<style scoped>
.assistant-page {
  max-width: 1080px;
  margin: 0 auto;
  padding: 12px 0 40px;
}
.mb {
  margin-bottom: 16px;
}
.block {
  margin-bottom: 18px;
}
.mt {
  margin-top: 14px;
}
.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
}
.toggle-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 18px;
  font-weight: 500;
}
.muted {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.7;
  margin: 6px 0 0;
}
.inline {
  margin-left: 10px;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
.row {
  display: flex;
  gap: 10px;
  width: 100%;
}
.grow {
  flex: 1;
  min-width: 0;
}
.field-block {
  width: 100%;
}
.hint {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
  margin-top: 6px;
}
.status-row {
  display: flex;
  gap: 22px;
  flex-wrap: wrap;
  padding: 12px 0;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  color: var(--muted);
  font-size: 14px;
}
.status-row b {
  color: var(--ink);
  font-weight: 500;
}
.error-text {
  margin: 10px 0 0;
  color: var(--el-color-danger);
  font-size: 13px;
  line-height: 1.6;
}
.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 14px;
}
.steps {
  margin: 0;
  padding-left: 22px;
  color: var(--ink);
  line-height: 1.9;
  font-size: 14px;
}
.steps code {
  background: var(--surface-soft);
  padding: 2px 6px;
  border-radius: 4px;
  word-break: break-all;
}
.log-line {
  display: flex;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--line);
  font-size: 13px;
  line-height: 1.6;
}
.log-line:last-child {
  border-bottom: 0;
}
.log-time {
  color: var(--muted);
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}
.is-success {
  color: #2f8a58;
}
.is-error {
  color: var(--el-color-danger);
}
@media (max-width: 767px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
  .toggle-row {
    align-items: flex-start;
  }
  .row {
    flex-direction: column;
  }
}
</style>
