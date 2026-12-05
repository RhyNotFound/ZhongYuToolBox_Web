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
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <div class="mc-fill" :style="{ width: percent + '%' }"></div>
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
  const element = root.value
  if (!element) return
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0) return
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  update(props.min + ratio * (props.max - props.min))
}

function onPointerDown(event: PointerEvent) {
  dragging = true
  root.value?.setPointerCapture(event.pointerId)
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
  position: relative;
  width: 100%;
  height: 34px;
  box-sizing: border-box;
  overflow: hidden;
  border: 2px solid #171717;
  border-radius: 2px;
  background: #3d3d3d;
  box-shadow: inset 2px 2px 0 #5c5c5c, inset -2px -2px 0 #252525;
  cursor: pointer;
  outline: none;
  user-select: none;
  touch-action: none;
}
.mc-slider:focus-visible {
  border-color: var(--el-color-primary);
  box-shadow: inset 2px 2px 0 #5c5c5c, inset -2px -2px 0 #252525, 0 0 0 2px var(--el-color-primary-light-5);
}
.mc-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: linear-gradient(#86d46f, #4e9c3d);
  box-shadow: inset 0 2px 0 #b8ef9f, inset 0 -2px 0 #2f6b27;
  pointer-events: none;
}
.mc-value {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.4px;
  text-shadow: 1px 1px 0 #1d1d1d, -1px -1px 0 #1d1d1d;
  pointer-events: none;
}
</style>
