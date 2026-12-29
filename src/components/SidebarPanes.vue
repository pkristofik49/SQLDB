<script setup>
import { ref, computed, watch, nextTick } from 'vue';

const props = defineProps({
  managing: Boolean,
  splitAfter: String,
});
const order = defineModel({ type: Array, required: true });
const emit = defineEmits(['height']);
const container = ref(null);
const panes = computed(() => (props.managing ? ['connections'] : order.value));
const marker = ref(null);
const previewLabel = ref(null);
let drag;

function sections() {
  return [...container.value.querySelectorAll(':scope > section')];
}
watch(
  [container, () => props.managing],
  ([element, managing], _, cleanup) => {
    if (!element || managing) return;
    const projects = element.querySelector('.projects-pane');
    const measure = () =>
      emit('height', element.clientHeight - projects.offsetHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(projects);
    measure();
    cleanup(() => observer.disconnect());
  },
  { flush: 'post' },
);
function move(from, to) {
  if (from === to || to < 0 || to >= order.value.length) return;
  const updated = [...order.value];
  const [pane] = updated.splice(from, 1);
  updated.splice(to, 0, pane);
  order.value = updated;
}
function start(event) {
  if (props.managing || event.button !== 0 || !event.isPrimary) return;
  const heading = event.target.closest('.sidebar-section-heading');
  if (!heading || event.target.closest('button')) return;
  const from = sections().indexOf(heading.parentElement);
  if (from < 0) return;
  drag = {
    from,
    startY: event.clientY,
    name: heading.querySelector('span').textContent,
    pointer: event.pointerId,
  };
  heading.focus({ preventScroll: true });
  container.value.setPointerCapture(event.pointerId);
}
function preview(event) {
  if (!drag || drag.pointer !== event.pointerId) return;
  const { clientX: x, clientY: y } = event;
  const box = container.value.getBoundingClientRect();
  marker.value = null;
  if (!previewLabel.value && Math.abs(y - drag.startY) < 4) return;
  previewLabel.value = {
    name: drag.name,
    top: y - box.top + (y + 46 < box.bottom ? 12 : -40),
  };
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
  const rects = sections().map((el) => el.getBoundingClientRect());
  const index = rects.findIndex((rect) => y < rect.bottom);
  const to = index < 0 ? rects.length - 1 : index;
  if (to === drag.from) return;
  const edge = to < drag.from ? rects[to].top : rects[to].bottom;
  marker.value = { to, top: Math.min(edge - box.top, box.height - 2) };
}
function cancel() {
  if (!drag) return;
  const { pointer } = drag;
  drag = null;
  marker.value = null;
  previewLabel.value = null;
  if (container.value.hasPointerCapture(pointer))
    container.value.releasePointerCapture(pointer);
}
function drop(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  preview(event);
  if (marker.value) move(drag.from, marker.value.to);
  cancel();
}
function keydown(event) {
  if (event.key === 'Escape') return cancel();
  if (props.managing || !event.target.matches('.sidebar-section-heading'))
    return;
  if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const heading = event.target;
  const from = sections().indexOf(heading.parentElement);
  move(from, from + (event.key === 'ArrowUp' ? -1 : 1));
  nextTick(() => heading.focus());
}
</script>

<template>
  <div
    ref="container"
    class="sidebar-panes"
    :class="{ reorderable: !managing, reordering: previewLabel }"
    @pointerdown="start"
    @pointermove="preview"
    @pointerup="drop"
    @pointercancel="cancel"
    @lostpointercapture="cancel"
    @keydown="keydown"
  >
    <template
      v-for="name in panes"
      :key="name"
    >
      <slot :name="name" />
      <slot
        v-if="name === splitAfter"
        name="splitter"
      />
    </template>
    <slot
      v-if="managing"
      name="guide"
    />
    <div
      v-if="marker"
      class="pane-drop-line"
      :style="{ top: marker.top + 'px' }"
    ></div>
    <div
      v-if="previewLabel"
      class="pane-preview"
      aria-hidden="true"
      :style="{ top: previewLabel.top + 'px' }"
    >
      {{ previewLabel.name }}
    </div>
  </div>
</template>
