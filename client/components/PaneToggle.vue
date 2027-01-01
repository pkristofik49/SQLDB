<script setup>
import { computed, nextTick, inject } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

const collapsed = defineModel({ type: Boolean, required: true });
const props = defineProps({
  pane: String,
  expandLabel: String,
  collapseLabel: String,
});
const maximized = inject('maximizedPane', null);
const active = computed(() => maximized?.value === props.pane);
const action = computed(() =>
  active.value ? t('layout.restore') : t('layout.maximize'),
);
const label = computed(() =>
  collapsed.value ? props.expandLabel : props.collapseLabel,
);

async function toggle(event, maximize = false) {
  function update() {
    if (maximize) maximized.value = active.value ? '' : props.pane;
    else collapsed.value = !collapsed.value;
  }
  const pane = event.currentTarget.closest('section');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update();
    return;
  }
  const panels = [...pane.parentElement.querySelectorAll(':scope > section')];
  const before = panels.map((el) => el.offsetHeight);
  for (const el of panels) {
    el.getAnimations().forEach((animation) => animation.cancel());
    el.classList.remove('moving-pane');
  }
  update();
  await nextTick();
  const after = panels.map((el) => el.offsetHeight);
  panels.forEach((el, i) => {
    if (before[i] === after[i]) return;
    el.classList.add('moving-pane');
    const motion = el.animate(
      [{ height: before[i] + 'px' }, { height: after[i] + 'px' }],
      { duration: 175, easing: 'ease-out' },
    );
    motion.onfinish = () => el.classList.remove('moving-pane');
  });
}
</script>

<template>
  <button
    v-if="maximized !== null && pane"
    type="button"
    class="icon-button pane-maximize"
    :title="action"
    :aria-label="action"
    :aria-pressed="active"
    @click="toggle($event, true)"
  >
    <Icon
      :name="active ? 'Minimize2' : 'Maximize2'"
      :size="14"
    />
  </button>
  <button
    type="button"
    class="icon-button pane-toggle"
    :title="label"
    :aria-label="label"
    :aria-expanded="!collapsed"
    @click="toggle"
  >
    <Icon
      name="ChevronUp"
      :size="17"
    />
  </button>
</template>
