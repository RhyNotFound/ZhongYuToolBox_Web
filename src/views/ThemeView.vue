<template>
  <div class="theme-page">
    <el-alert type="info" :closable="false" show-icon class="mb">
      仅影响本机界面：中文字体与英文字体可分别从系统已安装字体中选择，背景与文字颜色可任意选择。修改立即生效并自动保存，不会同步到账号或其他设备。
    </el-alert>

    <el-card class="block">
      <div class="toggle-row">
        <div>
          <div class="toggle-title">
            启用自定义主题
            <el-tag v-if="!customTheme.enabled" type="info" size="small" effect="plain">未启用</el-tag>
          </div>
          <p class="muted">开启后优先于浅色 / 深色外观；关闭即恢复系统浅色或深色主题。</p>
        </div>
        <el-switch :model-value="customTheme.enabled" size="large" aria-label="启用自定义主题" @change="onToggle" />
      </div>
    </el-card>

    <el-card class="block" header="界面字体">
      <el-form label-position="top">
        <div class="font-grid">
          <el-form-item label="英文字体（Latin）">
            <el-select
              v-model="latinFont"
              class="font-select"
              filterable
              allow-create
              default-first-option
              :reserve-keyword="false"
              :loading="fontsLoading"
              placeholder="搜索或输入英文字体，例如 Segoe UI"
            >
              <el-option v-for="option in fontOptions" :key="option.value" :label="option.label" :value="option.value">
                <span>{{ option.label }}</span>
                <span v-if="option.note" class="option-note">{{ option.note }}</span>
              </el-option>
            </el-select>
          </el-form-item>
          <el-form-item label="中文字体（中文）">
            <el-select
              v-model="cjkFont"
              class="font-select"
              filterable
              allow-create
              default-first-option
              :reserve-keyword="false"
              :loading="fontsLoading"
              placeholder="搜索或输入中文字体，例如 微软雅黑"
            >
              <el-option v-for="option in fontOptions" :key="option.value" :label="option.label" :value="option.value">
                <span>{{ option.label }}</span>
                <span v-if="option.note" class="option-note">{{ option.note }}</span>
              </el-option>
            </el-select>
          </el-form-item>
        </div>
      </el-form>
      <div class="hint">
        <span>{{ fontStatusText }}</span>
        <el-button :icon="Refresh" :loading="fontsLoading" @click="refreshFonts">刷新字体列表</el-button>
      </div>
      <div class="font-preview">
        <div class="preview-row">
          <span class="preview-label">英文预览</span>
          <p class="preview-title" :style="{ fontFamily: previewFontStack }">Aa Bb Cc · The quick brown fox 0123456789</p>
        </div>
        <div class="preview-row">
          <span class="preview-label">中文预览</span>
          <p class="preview-title" :style="{ fontFamily: previewFontStack }">中育工具箱 · 你努力学习的样子真好看</p>
        </div>
        <div class="preview-row">
          <span class="preview-label">中英混排</span>
          <p class="preview-text" :style="{ fontFamily: previewFontStack }">中育工具箱 ZhongYu ToolBox 1.1.16</p>
        </div>
      </div>
      <p class="muted tip">英文字体负责 Latin 字符，中文字体负责汉字；某个字体缺少字符时会自动回退到系统字体，不影响功能使用。</p>
    </el-card>

    <el-card class="block" header="背景与文字颜色">
      <div class="color-grid">
        <div class="color-field">
          <label class="field-label">背景颜色</label>
          <div class="color-control">
            <el-color-picker v-model="background" :predefine="PREDEFINE_COLORS" aria-label="选择背景颜色" />
            <el-input v-model="backgroundDraft" spellcheck="false" maxlength="7" placeholder="#f0eee9" @change="commitBackground" @keyup.enter="commitBackground" />
          </div>
          <p class="muted field-hint">内容区、页面底色会使用该颜色；卡片会在此基础上自动增减明度。</p>
        </div>
        <div class="color-field">
          <label class="field-label">文字颜色</label>
          <div class="color-control">
            <el-color-picker v-model="textColor" :predefine="PREDEFINE_COLORS" aria-label="选择文字颜色" />
            <el-input v-model="textDraft" spellcheck="false" maxlength="7" placeholder="#29242d" @change="commitText" @keyup.enter="commitText" />
          </div>
          <p class="muted field-hint">正文、标题与菜单文字会使用该颜色；次要文字会自动降低对比度。</p>
        </div>
      </div>

      <div class="contrast-row">
        <span>文字与背景对比度</span>
        <strong>{{ contrastText }}</strong>
        <el-tag :type="contrastTagType" size="small" effect="plain">{{ contrastGrade(contrast) }}</el-tag>
        <span v-if="contrast < 3" class="muted">当前配色阅读较吃力，建议提高对比度。</span>
      </div>

      <div class="preset-label">快速配色</div>
      <div class="preset-row">
        <button
          v-for="preset in PRESETS"
          :key="preset.name"
          type="button"
          class="preset"
          :style="{ background: preset.background, color: preset.text, borderColor: preset.text + '33' }"
          :title="preset.name"
          @click="applyPreset(preset)"
        >
          <span>Aa</span>
          <small>{{ preset.name }}</small>
        </button>
      </div>
    </el-card>

    <el-card class="block" header="AI 助手回复页面">
      <p class="muted">只影响 AI 笔记助手生成的回答图片，不会改变应用界面。可分别设置标题/正文的对齐、字号、背景与文字颜色，以及右下角 DeepSeek 标识的位置。</p>
      <el-form label-position="top">
        <div class="form-grid">
          <el-form-item label="标题对齐">
            <el-select v-model="answerTheme.titleAlign">
              <el-option label="靠左" value="left" />
              <el-option label="居中" value="center" />
              <el-option label="靠右" value="right" />
            </el-select>
          </el-form-item>
          <el-form-item label="标题字号">
            <MinecraftSlider v-model="answerTheme.titleSize" :min="24" :max="120" :step="2" unit="px" />
          </el-form-item>
          <el-form-item label="正文对齐">
            <el-select v-model="answerTheme.bodyAlign">
              <el-option label="靠左" value="left" />
              <el-option label="居中" value="center" />
              <el-option label="靠右" value="right" />
            </el-select>
          </el-form-item>
          <el-form-item label="正文字号">
            <MinecraftSlider v-model="answerTheme.bodySize" :min="20" :max="120" :step="2" unit="px" />
          </el-form-item>
          <el-form-item label="正文小标题字号">
            <MinecraftSlider v-model="answerTheme.subheadingSize" :min="20" :max="120" :step="2" unit="px" />
          </el-form-item>
          <el-form-item label="DeepSeek 标识位置">
            <el-select v-model="answerTheme.brandPosition">
              <el-option label="右下角" value="bottom-right" />
              <el-option label="左下角" value="bottom-left" />
              <el-option label="右上角" value="top-right" />
              <el-option label="左上角" value="top-left" />
              <el-option label="隐藏" value="hidden" />
            </el-select>
          </el-form-item>
          <el-form-item label="页面上留白">
            <MinecraftSlider v-model="answerTheme.paddingTop" :min="0" :max="400" :step="10" unit="px" />
          </el-form-item>
          <el-form-item label="页面下留白">
            <MinecraftSlider v-model="answerTheme.paddingBottom" :min="0" :max="400" :step="10" unit="px" />
          </el-form-item>
        </div>

        <div class="form-grid">
          <el-form-item>
            <template #label>
              <span class="label-with-switch">
                页面标题
                <el-switch v-model="answerTheme.showTitle" size="small" aria-label="显示回答页标题" />
              </span>
            </template>
            <el-input v-model="answerTheme.title" maxlength="80" placeholder="留空时使用提问文字" />
          </el-form-item>
          <el-form-item label="左右留白">
            <MinecraftSlider v-model="answerTheme.paddingX" :min="0" :max="400" :step="10" unit="px" />
          </el-form-item>
        </div>

        <div class="form-grid">
          <el-form-item label="英文回复字体">
            <el-select
              v-model="answerTheme.latinFont"
              filterable
              allow-create
              default-first-option
              :reserve-keyword="false"
              placeholder="选择或输入英文字体"
            >
              <el-option v-for="option in fontOptions" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="中文回复字体">
            <el-select
              v-model="answerTheme.cjkFont"
              filterable
              allow-create
              default-first-option
              :reserve-keyword="false"
              placeholder="选择或输入中文字体"
            >
              <el-option v-for="option in fontOptions" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="标题字重">
            <el-switch v-model="answerTheme.titleBold" active-text="粗体" inactive-text="常规" />
          </el-form-item>
        </div>

        <div class="color-grid">
          <div class="color-field">
            <label class="field-label">回答页背景</label>
            <div class="color-control">
              <el-color-picker v-model="answerTheme.background" :predefine="PREDEFINE_COLORS" aria-label="选择回答页背景颜色" />
              <el-input v-model="answerTheme.background" maxlength="7" spellcheck="false" placeholder="#ffffff" />
            </div>
          </div>
          <div class="color-field">
            <label class="field-label">回答页文字</label>
            <div class="color-control">
              <el-color-picker v-model="answerTheme.text" :predefine="PREDEFINE_COLORS" aria-label="选择回答页文字颜色" />
              <el-input v-model="answerTheme.text" maxlength="7" spellcheck="false" placeholder="#29242d" />
            </div>
          </div>
        </div>

        <div
          class="answer-preview"
          :style="{ background: answerTheme.background, color: answerTheme.text, paddingTop: answerTheme.paddingTop / 4 + 'px', paddingBottom: answerTheme.paddingBottom / 4 + 'px', paddingLeft: answerTheme.paddingX / 4 + 'px', paddingRight: answerTheme.paddingX / 4 + 'px' }"
        >
          <div
            v-if="answerTheme.showTitle"
            class="answer-preview-title"
            :style="{ textAlign: answerTheme.titleAlign, fontSize: answerTheme.titleSize / 4 + 'px', fontWeight: answerTheme.titleBold ? 700 : 400, fontFamily: fontCssStack(answerTheme.latinFont, answerTheme.cjkFont) }"
          >
            {{ answerTheme.title || '示例标题' }}
          </div>
          <div
            class="answer-preview-subheading"
            :style="{ textAlign: answerTheme.bodyAlign, fontSize: answerTheme.subheadingSize / 4 + 'px', fontFamily: fontCssStack(answerTheme.latinFont, answerTheme.cjkFont) }"
          >
            小标题示例
          </div>
          <div
            class="answer-preview-body"
            :style="{ textAlign: answerTheme.bodyAlign, fontSize: answerTheme.bodySize / 4 + 'px', fontFamily: fontCssStack(answerTheme.latinFont, answerTheme.cjkFont) }"
          >
            示例回答正文：H₂SO₄ 与 x² 会按当前字号、对齐和颜色渲染。
          </div>
          <span
            v-if="answerTheme.brandPosition !== 'hidden'"
            class="answer-preview-brand"
            :class="'is-' + answerTheme.brandPosition"
          >deepseek</span>
        </div>

        <div class="actions">
          <el-button :icon="RefreshLeft" @click="resetAnswerTheme">恢复回答页默认主题</el-button>
        </div>
      </el-form>
    </el-card>

    <el-card class="block" header="效果预览">
      <div class="demo">
        <aside class="demo-menu">
          <div class="demo-menu-item is-active">云笔记</div>
          <div class="demo-menu-item">新测评</div>
          <div class="demo-menu-item">图库</div>
          <div class="demo-menu-item">错题本</div>
        </aside>
        <div class="demo-main">
          <div class="demo-breadcrumb">工作空间 / 云笔记</div>
          <h3>页面标题示例</h3>
          <p>这是一段正文文字，用于检查当前字体、背景和文字颜色搭配是否清晰。界面中的卡片、输入框与按钮会使用同一套颜色。</p>
          <div class="demo-controls">
            <el-button type="primary">主要操作</el-button>
            <el-button>次要操作</el-button>
            <el-tag effect="plain">标签</el-tag>
          </div>
          <el-input model-value="输入框示例文字" readonly />
        </div>
      </div>
    </el-card>

    <div class="actions">
      <el-button :icon="RefreshLeft" @click="resetAll">恢复默认外观</el-button>
      <span class="muted">修改会自动保存到本机；清空浏览器数据会一并丢失。</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, RefreshLeft } from '@element-plus/icons-vue'
import MinecraftSlider from '@/components/MinecraftSlider.vue'
import {
  DEFAULT_CJK_FONT,
  DEFAULT_LATIN_FONT,
  contrastGrade,
  fontCssStack,
  normalizeHexColor
} from '@/utils/themePalette'
import {
  customTheme,
  customThemeContrast,
  resetCustomTheme,
  setCustomTheme,
  setCustomThemeEnabled
} from '@/composables/useCustomTheme'
import {
  fontSource,
  fontsError,
  fontsLoading,
  installedFonts,
  loadInstalledFonts
} from '@/composables/useInstalledFonts'
import { answerTheme, resetAnswerTheme } from '@/composables/useAnswerTheme'

const PREDEFINE_COLORS = [
  '#f0eee9', '#ffffff', '#f4ecd8', '#e8f1ec', '#e8eef7',
  '#29242d', '#1f2328', '#3a3327', '#2b3a33', '#1b2b3a',
  '#705776', '#cbb2d4', '#d9534f', '#e6a23c', '#67c23a', '#409eff'
]

const PRESETS = [
  { name: '原版浅紫', background: '#f0eee9', text: '#29242d' },
  { name: '夜间深紫', background: '#1c191f', text: '#f0eee9' },
  { name: '护眼米黄', background: '#f4ecd8', text: '#3a3327' },
  { name: '纯净白', background: '#ffffff', text: '#1f2328' },
  { name: '深海蓝', background: '#0f2233', text: '#dbe9f4' },
  { name: '森林绿', background: '#10241c', text: '#dff0e4' }
]

const contrast = computed(() => customThemeContrast())
const contrastText = computed(() => contrast.value.toFixed(2) + ':1')
const contrastTagType = computed(() => contrast.value >= 4.5 ? 'success' : contrast.value >= 3 ? 'warning' : 'danger')
const previewFontStack = computed(() => fontCssStack(customTheme.latinFont, customTheme.cjkFont))

const fontOptions = computed(() => {
  const options: Array<{ value: string; label: string; note?: string }> = [
    { value: DEFAULT_LATIN_FONT, label: DEFAULT_LATIN_FONT, note: '内置' }
  ]
  const seen = new Set([DEFAULT_LATIN_FONT.toLowerCase(), DEFAULT_CJK_FONT.toLowerCase()])
  if (DEFAULT_CJK_FONT.toLowerCase() !== DEFAULT_LATIN_FONT.toLowerCase()) {
    options.push({ value: DEFAULT_CJK_FONT, label: DEFAULT_CJK_FONT, note: '内置' })
  }
  for (const font of installedFonts.value) {
    const key = font.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    options.push({ value: font, label: font })
  }
  for (const current of [customTheme.latinFont, customTheme.cjkFont]) {
    if (current && !seen.has(current.toLowerCase())) {
      seen.add(current.toLowerCase())
      options.push({ value: current, label: current, note: '当前' })
    }
  }
  return options
})

const fontStatusText = computed(() => {
  if (fontsLoading.value) return '正在读取系统已安装字体…'
  const count = installedFonts.value.length
  const suffix = fontsError.value ? '（' + fontsError.value + '）' : ''
  if (fontSource.value === 'native') return '已从 Windows 读取 ' + count + ' 个已安装字体，可分别设置中文与英文字体。' + suffix
  if (fontSource.value === 'browser') return '已读取 ' + count + ' 个本机字体，可分别搜索选择中文与英文字体。' + suffix
  if (fontSource.value === 'detected') return '已检测到 ' + count + ' 个常用字体；未列出的字体可直接输入名称。' + suffix
  return '未能自动读取字体列表，请直接输入已安装字体的名称（如 微软雅黑）。' + suffix
})

/** 修改任意外观项时自动启用自定义主题，避免“调了却没生效”。 */
function updateTheme(patch: Parameters<typeof setCustomTheme>[0]) {
  if (!customTheme.enabled) setCustomThemeEnabled(true)
  setCustomTheme(patch)
}

const latinFont = computed({
  get: () => customTheme.latinFont,
  set: (value: string) => updateTheme({ latinFont: value })
})

const cjkFont = computed({
  get: () => customTheme.cjkFont,
  set: (value: string) => updateTheme({ cjkFont: value })
})

const background = computed({
  get: () => customTheme.background,
  set: (value: string | null) => { if (value) updateTheme({ background: value }) }
})

const textColor = computed({
  get: () => customTheme.text,
  set: (value: string | null) => { if (value) updateTheme({ text: value }) }
})

const backgroundDraft = ref(customTheme.background)
const textDraft = ref(customTheme.text)
watch(() => customTheme.background, value => { backgroundDraft.value = value })
watch(() => customTheme.text, value => { textDraft.value = value })

function commitBackground() {
  const normalized = normalizeHexColor(backgroundDraft.value)
  if (!normalized) {
    backgroundDraft.value = customTheme.background
    ElMessage.warning('背景颜色格式应为 #RGB 或 #RRGGBB')
    return
  }
  updateTheme({ background: normalized })
}

function commitText() {
  const normalized = normalizeHexColor(textDraft.value)
  if (!normalized) {
    textDraft.value = customTheme.text
    ElMessage.warning('文字颜色格式应为 #RGB 或 #RRGGBB')
    return
  }
  updateTheme({ text: normalized })
}

function onToggle(value: string | number | boolean) {
  setCustomThemeEnabled(Boolean(value))
}

function applyPreset(preset: { background: string; text: string }) {
  setCustomThemeEnabled(true)
  setCustomTheme({ background: preset.background, text: preset.text })
}

async function refreshFonts() {
  await loadInstalledFonts(true)
  if (!installedFonts.value.length) ElMessage.warning('未读取到已安装字体，可手动输入字体名称')
}

async function resetAll() {
  try {
    await ElMessageBox.confirm(
      '将清除本机保存的自定义字体与颜色，并恢复内置的浅色 / 深色外观。',
      '恢复默认外观',
      { type: 'warning', confirmButtonText: '恢复默认', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  resetCustomTheme()
  resetAnswerTheme()
  backgroundDraft.value = customTheme.background
  textDraft.value = customTheme.text
  ElMessage.success('已恢复默认外观')
}

onMounted(() => {
  loadInstalledFonts()
})
</script>

<style scoped>
.theme-page {
  max-width: 1080px;
  margin: 0 auto;
}
.mb {
  margin-bottom: 16px;
}
.block {
  margin-bottom: 18px;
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
.font-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
.font-select {
  width: 100%;
}
.option-note {
  float: right;
  margin-left: 12px;
  color: var(--muted);
  font-size: 12px;
}
.hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--muted);
  font-size: 13px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}
.font-preview {
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--canvas);
  padding: 20px 24px;
}
.preview-row + .preview-row {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px dashed var(--line);
}
.preview-label {
  font-size: 12px;
  color: var(--muted);
  letter-spacing: 0.08em;
}
.preview-title {
  margin: 6px 0 0;
  font-size: 24px;
  line-height: 1.4;
  font-weight: 500;
  color: var(--ink);
  overflow-wrap: anywhere;
}
.preview-text {
  margin: 6px 0 0;
  font-size: 16px;
  color: var(--ink);
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.tip {
  margin-top: 12px;
}
.color-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.field-label {
  display: block;
  font-size: 15px;
  color: var(--ink);
  margin-bottom: 10px;
}
.color-control {
  display: flex;
  align-items: center;
  gap: 10px;
}
.color-control :deep(.el-color-picker) {
  flex-shrink: 0;
}
.color-control :deep(.el-input) {
  flex: 1;
  min-width: 0;
}
.field-hint {
  min-height: 42px;
}
.contrast-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 12px 0 4px;
  border-top: 1px solid var(--line);
  font-size: 14px;
}
.preset-label {
  margin: 18px 0 10px;
  font-size: 14px;
  color: var(--muted);
}
.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}
.preset {
  width: 106px;
  height: 62px;
  border-radius: 14px;
  border: 1px solid;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-family: inherit;
  transition: transform 120ms ease, box-shadow 120ms ease;
}
.preset:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.16);
}
.preset:active {
  transform: scale(0.98);
}
.preset span {
  font-size: 20px;
  line-height: 1;
}
.preset small {
  font-size: 11px;
  opacity: 0.85;
}
.demo {
  display: flex;
  border: 1px solid var(--line);
  border-radius: 16px;
  overflow: hidden;
  background: var(--canvas);
}
.demo-menu {
  width: 170px;
  flex-shrink: 0;
  padding: 14px 10px;
  background: var(--surface);
  border-right: 1px solid var(--line);
}
.demo-menu-item {
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 14px;
  color: var(--muted);
}
.demo-menu-item.is-active {
  background: var(--accent-soft);
  color: var(--accent);
}
.demo-main {
  flex: 1;
  min-width: 0;
  padding: 20px 24px;
}
.demo-breadcrumb {
  font-size: 12px;
  color: var(--muted);
}
.demo-main h3 {
  margin: 8px 0 10px;
  font-size: 26px;
  font-weight: 500;
  color: var(--ink);
}
.demo-main p {
  margin: 0 0 16px;
  line-height: 1.7;
  color: var(--ink);
}
.demo-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.actions {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  margin: 4px 0 8px;
}
.answer-preview {
  position: relative;
  min-height: 180px;
  margin: 14px 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
}
.label-with-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.answer-preview-title {
  font-weight: 600;
  line-height: 1.35;
  margin-bottom: 10px;
}
.answer-preview-body {
  line-height: 1.55;
  opacity: 0.9;
}
.answer-preview-subheading {
  font-weight: 600;
  line-height: 1.35;
  margin: 8px 0 6px;
}
.answer-preview-brand {
  position: absolute;
  color: #5786fe;
  font-size: 12px;
  font-weight: 600;
}
.answer-preview-brand.is-bottom-right { right: 12px; bottom: 8px; }
.answer-preview-brand.is-bottom-left { left: 12px; bottom: 8px; }
.answer-preview-brand.is-top-right { right: 12px; top: 8px; }
.answer-preview-brand.is-top-left { left: 12px; top: 8px; }
@media (max-width: 767px) {
  .color-grid {
    grid-template-columns: 1fr;
  }
  .font-grid {
    grid-template-columns: 1fr;
  }
  .toggle-row {
    align-items: flex-start;
  }
  .demo-menu {
    display: none;
  }
}
</style>
