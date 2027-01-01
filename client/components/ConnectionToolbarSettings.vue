<script setup>
import { computed, ref, watch } from 'vue';
import {
  defaultToolbar,
  isSeparator,
  toolbarItems,
} from '../../shared/connection-toolbar';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({
  order: { type: Array, default: () => defaultToolbar },
  saving: Boolean,
});
const emit = defineEmits(['save']);
const selected = ref(props.order[0]);
const index = computed(() => props.order.indexOf(selected.value));
const dragged = ref('');
const target = ref('');

watch(
  () => props.order,
  (order, previous) => {
    if (!order.includes(selected.value) || order.length > previous.length)
      selected.value = order[0];
  },
);
function label(key) {
  return isSeparator(key)
    ? t('toolbar.separator', { number: key.split('-')[1] })
    : t(toolbarItems[key].label);
}
function addSeparator() {
  const keys = new Set(props.order);
  let number = 1;
  while (keys.has('separator-' + number)) number++;
  const key = 'separator-' + number;
  emit('save', [key, ...props.order]);
}
function removeSeparator() {
  emit(
    'save',
    props.order.filter((key) => key !== selected.value),
  );
}
function move(to) {
  const from = index.value;
  if (props.saving || to === from || to < 0 || to >= props.order.length) return;
  const order = [...props.order];
  order.splice(from, 1);
  order.splice(to, 0, selected.value);
  emit('save', order);
}
function start(event, key) {
  dragged.value = selected.value = key;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', key);
}
function stop() {
  dragged.value = target.value = '';
}
function drop(to) {
  if (dragged.value) move(to);
  stop();
}
</script>
<template>
  <div class="toolbar-settings">
    <h4>{{ t('toolbar.title') }}</h4>
    <p>{{ t('toolbar.help') }}</p>
    <div class="order">
      <button
        v-for="(key, i) in order"
        :key="key"
        :title="label(key)"
        :aria-label="label(key)"
        :aria-pressed="selected === key"
        :class="{ target: target === key }"
        :draggable="!saving"
        :disabled="saving"
        @click="selected = key"
        @dragstart="start($event, key)"
        @dragover.prevent="dragged && (target = key)"
        @dragend="stop"
        @drop.prevent="drop(i)"
      >
        <span
          v-if="isSeparator(key)"
          class="divider"
        ></span>
        <Icon
          v-else
          :name="toolbarItems[key].icon"
        />
      </button>
    </div>
    <div class="controls">
      <button
        class="button secondary"
        :aria-label="t('toolbar.left')"
        :title="t('toolbar.left')"
        :disabled="saving || !index"
        @click="move(index - 1)"
      >
        <Icon
          name="ChevronLeft"
          :size="16"
        />
      </button>
      <span>{{ label(selected) }}</span>
      <button
        class="button secondary"
        :aria-label="t('toolbar.right')"
        :title="t('toolbar.right')"
        :disabled="saving || index === order.length - 1"
        @click="move(index + 1)"
      >
        <Icon
          name="ChevronRight"
          :size="16"
        />
      </button>
      <button
        class="button secondary"
        :disabled="saving"
        @click="addSeparator"
      >
        <Icon
          name="Plus"
          :size="15"
        />
        {{ t('toolbar.addSeparator') }}
      </button>
      <button
        v-if="isSeparator(selected)"
        class="icon-button danger-hover"
        :title="t('toolbar.removeSeparator')"
        :aria-label="t('toolbar.removeSeparator')"
        :disabled="saving"
        @click="removeSeparator"
      >
        <Icon
          name="Trash2"
          :size="16"
        />
      </button>
      <button
        class="button secondary"
        :disabled="saving || order.every((key, i) => key === defaultToolbar[i])"
        @click="emit('save', defaultToolbar)"
      >
        {{ t('toolbar.reset') }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.toolbar-settings {
  padding-top: 16px;
  margin-top: 18px;
  border-top: 1px solid var(--line);
  font-size: 0.875rem;
}
h4 {
  margin: 0;
}
p {
  color: var(--muted);
  margin: 6px 0 12px;
}
.order,
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.divider {
  height: 20px;
  border-left: 2px solid currentColor;
}
.order button {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 6px;
  cursor: grab;
  width: 40px;
  height: 36px;
  min-width: 0;
  padding: 2px;
}
.order button[aria-pressed='true'] {
  color: var(--green);
  border-color: currentColor;
  background: color-mix(in srgb, currentColor 12%, transparent);
}
.order button.target {
  outline: 2px dashed var(--green);
}
.controls {
  margin-top: 10px;
}
.controls span {
  text-align: center;
  width: min(212px, 52%);
  font-size: 0.8125rem;
}
</style>
