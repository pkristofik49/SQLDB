<script setup>
import { computed, nextTick } from 'vue';
import Icon from './AppIcon.vue';

const collapsed = defineModel({ type: Boolean, required: true });
const props = defineProps({ expandLabel: String, collapseLabel: String });
const label = computed(() =>
  collapsed.value ? props.expandLabel : props.collapseLabel,
);

async function toggle(event) {
  const pane = event.currentTarget.closest('section');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    collapsed.value = !collapsed.value;
    return;
  }
  const panels = pane.classList.contains('projects-pane')
    ? [pane]
    : [
        ...pane.parentElement.querySelectorAll(
          ':scope > .connections-pane, :scope > .explorer-pane',
        ),
      ];
  const before = panels.map((el) => el.offsetHeight);
  for (const el of panels) {
    el.getAnimations().forEach((animation) => animation.cancel());
    el.classList.remove('moving-pane');
  }
  collapsed.value = !collapsed.value;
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
