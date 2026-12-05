<template>
  <div
    ref="root"
    class="mc-slider"
    role="slider"
    tabindex="0"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="modelValue"
    :aria-valuetext="modelValue + unit"
    @keydown.left.prevent="nudge(-1)"
    @keydown.right.prevent="nudge(1)"
    @keydown.down.prevent="nudge(-1)"
    @keydown.up.prevent="nudge(1)"
    @keydown.home.prevent="update(min)"
    @keydown.end.prevent="update(max)"
  >
    <div
      ref="track"
      class="mc-track"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <span class="mc-thumb" :style="{ left: percent + '%' }"></span>
    </div>
    <span class="mc-value">{{ modelValue }}{{ unit }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

const props = withDefaults(defineProps<{
  modelValue: number
  min?: number
  max?: number
  step?: number
  unit?: string
}>(), {
  min: 0,
  max: 100,
  step: 1,
  unit: ''
})

const emit = defineEmits<{
  (event: 'update:modelValue', value: number): void
}>()

const root = ref<HTMLElement | null>(null)
const track = ref<HTMLElement | null>(null)
let dragging = false

const percent = computed(() => {
  const range = Math.max(1, props.max - props.min)
  return Math.max(0, Math.min(100, (props.modelValue - props.min) / range * 100))
})

function update(value: number) {
  const clamped = Math.max(props.min, Math.min(props.max, value))
  const stepped = Math.round((clamped - props.min) / props.step) * props.step + props.min
  emit('update:modelValue', Math.max(props.min, Math.min(props.max, stepped)))
}

function nudge(direction: number) {
  update(props.modelValue + direction * props.step)
}

function setFromClientX(clientX: number) {
  const element = track.value
  if (!element) return
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0) return
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  update(props.min + ratio * (props.max - props.min))
}

function onPointerDown(event: PointerEvent) {
  dragging = true
  track.value?.setPointerCapture(event.pointerId)
  root.value?.focus()
  setFromClientX(event.clientX)
}

function onPointerMove(event: PointerEvent) {
  if (dragging) setFromClientX(event.clientX)
}

function onPointerUp() {
  dragging = false
}
</script>

<style scoped>
.mc-slider {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 32px;
  outline: none;
  user-select: none;
}
.mc-slider:focus-visible .mc-track {
  box-shadow: 0 0 0 2px var(--el-color-primary-light-5);
}
.mc-track {
  position: relative;
  flex: 1 1 auto;
  height: 8px;
  margin: 0 9px;
  border-radius: 999px;
  background: var(--el-fill-color-dark);
  cursor: pointer;
  touch-action: none;
}
.mc-thumb {
  position: absolute;
  top: 50%;
  width: 18px;
  height: 18px;
  border: 2px solid var(--el-color-primary);
  border-radius: 4px;
  background: var(--el-bg-color);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18);
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.mc-value {
  flex: 0 0 48px;
  color: var(--el-text-color-regular);
  font-size: 13px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
