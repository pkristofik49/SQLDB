<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { t } from '../preferences';
import WorkspaceSplitter from './WorkspaceSplitter.vue';

const props = defineProps({
  collapsed: { type: Object, required: true },
});
const order = defineModel({ type: Array, required: true });
const sizes = defineModel('sizes', { type: Object, required: true });
const emit = defineEmits(['change']);
const container = ref(null);
const marker = ref(null);
const panes = computed(() => {
  const preview = marker.value;
  return preview ? reorder(preview.from, preview.to) : order.value;
});
const previewLabel = ref(null);
let drag;

const height = ref(600);
const headings = ref({});
const expanded = computed(() =>
  panes.value.filter((name) => !props.collapsed[name]),
);
const group = computed(() => [...expanded.value].sort().join('-'));
const defaults = {
  connections: 210,
  explorer: 160,
  projects: 100,
  files: 180,
  locations: 180,
};
const splitLabels = {
  'connections-explorer': 'layout.connectionsResize',
  'connections-projects': 'layout.connectionsProjectsResize',
  'explorer-projects': 'layout.projectsExplorerResize',
  'connections-files': 'layout.connectionsFilesResize',
  'explorer-files': 'layout.explorerFilesResize',
  'files-projects': 'layout.filesProjectsResize',
};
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
  // Keep dividers movable even when all sections share a short panel.
  const limit = (usable / names.length) * 0.8;
  const minimum = names.map((name) => Math.min(defaults[name], limit));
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
    const label = splitLabels[[above, below].sort().join('-')];
    result[above] = {
      below,
      label: label ?? 'layout.locationsResize',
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
  [container, () => order.value.join(',')],
  ([element], _, cleanup) => {
    if (!element) return;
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
function reorder(from, to) {
  const updated = [...order.value];
  const [pane] = updated.splice(from, 1);
  updated.splice(to, 0, pane);
  return updated;
}

// Animate from the currently visible positions, including interrupted moves.
const motions = new WeakMap();
watch(
  () => panes.value.join(','),
  async () => {
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const before = sections().map((el) => [el, el.getBoundingClientRect().top]);
    for (const [el] of before) motions.get(el)?.cancel();
    await nextTick();
    drag?.heading.focus({ preventScroll: true });
    if (reduced) return;
    for (const [el, top] of before) {
      const delta = top - el.getBoundingClientRect().top;
      if (!el.isConnected || Math.abs(delta) < 1) continue;
      const motion = el.animate(
        [{ transform: 'translateY(' + delta + 'px)' }, { transform: 'none' }],
        { duration: 200, easing: 'cubic-bezier(.2,.8,.25,1)' },
      );
      motions.set(el, motion);
    }
  },
);
function start(event) {
  if (drag || event.button !== 0 || !event.isPrimary) return;
  const heading = event.target.closest('.sidebar-section-heading');
  if (!heading || event.target.closest('button')) return;
  const from = sections().indexOf(heading.parentElement);
  if (from < 0) return;
  drag = {
    from,
    heading,
    // Keep hit areas stable while the panel contents slide past the pointer.
    rects: sections().map((el) => el.getBoundingClientRect()),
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
  if (!previewLabel.value && Math.abs(y - drag.startY) < 4) return;
  drag.heading.parentElement.classList.add('dragged-pane');
  previewLabel.value = {
    name: drag.name,
    top: y - box.top + (y + 46 < box.bottom ? 12 : -40),
  };
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) {
    marker.value = null;
    return;
  }
  const { rects, from } = drag;
  const index = rects.findIndex((rect) => y < rect.bottom);
  const to = index < 0 ? rects.length - 1 : index;
  if (to === marker.value?.to) return;
  if (to === from) {
    marker.value = null;
    return;
  }
  const edge = to < from ? rects[to].top : rects[to].bottom;
  marker.value = { from, to, top: Math.min(edge - box.top, box.height - 2) };
}
function cancel() {
  if (!drag) return;
  const { pointer, heading } = drag;
  heading.parentElement.classList.remove('dragged-pane');
  nextTick(() => heading.focus({ preventScroll: true }));
  drag = null;
  marker.value = null;
  previewLabel.value = null;
  if (container.value.hasPointerCapture(pointer))
    container.value.releasePointerCapture(pointer);
}
function drop(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  preview(event);
  if (marker.value) order.value = panes.value;
  cancel();
}
function keydown(event) {
  if (event.key === 'Escape') return cancel();
  if (drag || !event.target.matches('.sidebar-section-heading')) return;
  if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const heading = event.target;
  const from = sections().indexOf(heading.parentElement);
  const to = from + (event.key === 'ArrowUp' ? -1 : 1);
  if (to < 0 || to >= order.value.length) return;
  order.value = reorder(from, to);
  nextTick(() => heading.focus());
}
</script>

<template>
  <div
    ref="container"
    class="sidebar-panes reorderable"
    :class="{ reordering: previewLabel }"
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
