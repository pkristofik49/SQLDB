<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { t } from '../preferences';
import WorkspaceSplitter from './WorkspaceSplitter.vue';

const props = defineProps({
  managing: Boolean,
  collapsed: { type: Object, required: true },
});
const order = defineModel({ type: Array, required: true });
const sizes = defineModel('sizes', { type: Object, required: true });
const emit = defineEmits(['change']);
const container = ref(null);
const panes = computed(() => (props.managing ? ['connections'] : order.value));
const marker = ref(null);
const previewLabel = ref(null);
let drag;

const height = ref(600);
const headings = ref({});
const expanded = computed(() =>
  props.managing ? [] : panes.value.filter((name) => !props.collapsed[name]),
);
const group = computed(() => [...expanded.value].sort().join('-'));
const defaults = { connections: 210, explorer: 160, projects: 100 };
const sum = (items) => items.reduce((total, value) => total + value, 0);
const layout = computed(() => {
  const names = expanded.value;
  const result = {};
  if (!names.length) return result;
  const closed = panes.value.filter((name) => props.collapsed[name]);
  const headers = sum(closed.map((name) => headings.value[name] || 39));
  const usable = Math.max(1, height.value - headers - (names.length - 1) * 10);
  const saved = sizes.value[group.value];
  const weights = names.map((name) => {
    const value = saved?.[name];
    return Number.isFinite(value) && value > 0 ? value : 1;
  });
  const total = sum(weights);
  const scale = Math.min(1, usable / sum(names.map((name) => defaults[name])));
  const minimum = names.map((name) => defaults[name] * scale);
  // Redistribute only the space remaining above each pane's minimum.
  const extra = weights.map((weight, i) =>
    Math.max(0, (usable * weight) / total - minimum[i]),
  );
  const factor = Math.max(0, usable - sum(minimum)) / (sum(extra) || 1);
  names.forEach((name, i) => {
    const size = minimum[i] + extra[i] * factor;
    result[name] = { size, min: minimum[i], style: { height: size + 'px' } };
  });
  return result;
});
const dividers = computed(() => {
  const result = {};
  expanded.value.slice(0, -1).forEach((above, i) => {
    const below = expanded.value[i + 1];
    const top = layout.value[above];
    const bottom = layout.value[below];
    const pair = top.size + bottom.size;
    const label = ![above, below].includes('projects')
      ? 'layout.connectionsResize'
      : [above, below].includes('explorer')
        ? 'layout.projectsExplorerResize'
        : 'layout.connectionsProjectsResize';
    result[above] = {
      below,
      label,
      pair,
      max: Math.max(top.min, pair - bottom.min),
    };
  });
  return result;
});
function resize(above, value) {
  const { below, pair } = dividers.value[above];
  const updated = {};
  for (const name of expanded.value) updated[name] = layout.value[name].size;
  updated[above] = value;
  updated[below] = pair - value;
  sizes.value = { ...sizes.value, [group.value]: updated };
}

function sections() {
  return [...container.value.querySelectorAll(':scope > section')];
}
watch(
  [container, () => props.managing],
  ([element, managing], _, cleanup) => {
    if (!element || managing) return;
    const measure = () => {
      if (!element.clientHeight) return;
      height.value = element.clientHeight;
      const measured = {};
      sections().forEach((section, i) => {
        measured[panes.value[i]] = section.querySelector(
          '.sidebar-section-heading',
        ).offsetHeight;
      });
      headings.value = measured;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const heading of element.querySelectorAll('.sidebar-section-heading'))
      observer.observe(heading);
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
      <slot
        :name="name"
        :pane-style="layout[name]?.style"
      />
      <WorkspaceSplitter
        v-if="dividers[name]"
        class="connections-splitter"
        orientation="horizontal"
        :label="t(dividers[name].label)"
        :model-value="layout[name].size"
        :min="layout[name].min"
        :max="dividers[name].max"
        :reset-value="dividers[name].pair / 2"
        @update:model-value="resize(name, $event)"
        @change="emit('change')"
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
