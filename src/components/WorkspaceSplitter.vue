<script setup>
import { ref, onBeforeUnmount } from 'vue';
import { t } from '../preferences';
const props = defineProps({
  modelValue: Number,
  min: Number,
  max: Number,
  label: String,
  orientation: String,
  resetValue: Number,
  step: { type: Number, default: 10 },
  pixelsPerUnit: { type: Number, default: 1 },
  unit: { type: String, default: 'px' },
});
const emit = defineEmits(['update:modelValue', 'change']);
const dragging = ref(false);
let pointer, origin, initial, scale;
const coordinate = (event) =>
  props.orientation === 'vertical' ? event.clientX : event.clientY;
function update(value) {
  emit('update:modelValue', Math.min(props.max, Math.max(props.min, value)));
}
function start(event) {
  if (event.button !== 0 || !event.isPrimary || dragging.value) return;
  event.preventDefault();
  event.currentTarget.focus({ preventScroll: true });
  pointer = event.pointerId;
  origin = coordinate(event);
  initial = props.modelValue;
  scale = props.pixelsPerUnit || 1;
  dragging.value = true;
  event.currentTarget.setPointerCapture(pointer);
  document.documentElement.classList.add(`resizing-${props.orientation}`);
}
function move(event) {
  if (dragging.value && event.pointerId === pointer)
    update(initial + (coordinate(event) - origin) / scale);
}
function finish(event) {
  if (!dragging.value || (event && event.pointerId !== pointer)) return;
  dragging.value = false;
  document.documentElement.classList.remove(`resizing-${props.orientation}`);
  emit('change');
}
function keydown(event) {
  const keys =
    props.orientation === 'vertical'
      ? ['ArrowLeft', 'ArrowRight']
      : ['ArrowUp', 'ArrowDown'];
  if (![...keys, 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const delta = props.step * (event.shiftKey ? 5 : 1);
  update(
    event.key === 'Home'
      ? props.min
      : event.key === 'End'
        ? props.max
        : props.modelValue + (event.key === keys[0] ? -delta : delta),
  );
  emit('change');
}
function reset() {
  update(props.resetValue);
  emit('change');
}
onBeforeUnmount(finish);
</script>
<template>
  <div
    role="separator"
    tabindex="0"
    class="workspace-splitter"
    :class="[orientation, { dragging }]"
    :aria-orientation="orientation"
    :aria-label="label"
    :title="t('layout.resizeHint')"
    :aria-valuemin="Math.round(min)"
    :aria-valuemax="Math.round(max)"
    :aria-valuenow="Math.round(modelValue)"
    :aria-valuetext="Math.round(modelValue) + unit"
    @pointerdown="start"
    @pointermove="move"
    @pointerup="finish"
    @pointercancel="finish"
    @lostpointercapture="finish"
    @keydown="keydown"
    @dblclick="reset"
  >
    <span aria-hidden="true"></span>
  </div>
</template>
