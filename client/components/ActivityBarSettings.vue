<script setup>
import { ref } from 'vue';
import { activityItems, defaultActivityBar } from '../../shared/activity-bar';
import { isSeparator } from '../../shared/connection-toolbar';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

defineProps({ saving: Boolean });
const bar = defineModel({ type: Object, default: () => defaultActivityBar });
const dragged = ref('');
const target = ref('');
function move(key, index) {
  const order = [...bar.value.order];
  const from = order.indexOf(key);
  if (from < 0 || index < 0 || index >= order.length) return;
  order.splice(from, 1);
  order.splice(index, 0, key);
  bar.value = { ...bar.value, order };
}
function toggle(key) {
  const hidden = new Set(bar.value.hidden);
  if (!hidden.delete(key)) hidden.add(key);
  bar.value = { ...bar.value, hidden: [...hidden] };
}
function separator(remove) {
  const { order } = bar.value;
  let id = 1;
  while (order.includes('separator-' + id)) id++;
  bar.value = {
    ...bar.value,
    hidden: bar.value.hidden.filter((key) => key !== remove),
    order: remove
      ? order.filter((key) => key !== remove)
      : ['separator-' + id, ...order],
  };
}
function start(event, key) {
  dragged.value = key;
  event.dataTransfer.setData('text/plain', key);
  event.dataTransfer.effectAllowed = 'move';
}
function stop() {
  dragged.value = target.value = '';
}
</script>
<template>
  <div class="bar-settings">
    <p>{{ t('bar.help') }}</p>
    <div
      v-for="(key, i) in bar.order"
      :key="key"
      class="bar-row"
      :class="{ target: target === key }"
      :draggable="!saving"
      @dragstart="start($event, key)"
      @dragover.prevent="dragged && (target = key)"
      @dragend="stop"
      @drop.prevent="
        move(dragged, i);
        stop();
      "
    >
      <Icon
        name="GripVertical"
        :size="15"
      />
      <label>
        <input
          type="checkbox"
          :checked="!bar.hidden.includes(key)"
          :disabled="saving"
          @change="toggle(key)"
        />
        <template v-if="isSeparator(key)">
          {{ t('toolbar.separator', { number: key.split('-')[1] }) }}
          <span class="divider"></span>
        </template>
        <template v-else>
          <Icon
            :name="activityItems[key].icon"
            :size="16"
          />
          {{ t(activityItems[key].label) }}
        </template>
      </label>
      <button
        v-if="isSeparator(key)"
        class="icon-button"
        :disabled="saving"
        :title="t('toolbar.removeSeparator')"
        @click="separator(key)"
      >
        <Icon
          name="Trash2"
          :size="15"
        />
      </button>
      <button
        class="icon-button"
        :title="t('bar.up')"
        :disabled="saving || !i"
        @click="move(key, i - 1)"
      >
        <Icon
          name="ChevronUp"
          :size="16"
        />
      </button>
      <button
        class="icon-button"
        :title="t('bar.down')"
        :disabled="saving || i === bar.order.length - 1"
        @click="move(key, i + 1)"
      >
        <Icon
          name="ChevronDown"
          :size="16"
        />
      </button>
    </div>
    <footer>
      <button
        class="button secondary"
        :disabled="saving"
        @click="separator()"
      >
        {{ t('toolbar.addSeparator') }}
      </button>
      <button
        class="button secondary"
        :disabled="saving"
        @click="bar = { ...defaultActivityBar }"
      >
        {{ t('bar.reset') }}
      </button>
    </footer>
  </div>
</template>
<style scoped>
.bar-settings p {
  color: var(--muted);
  font-size: 0.875rem;
  margin-bottom: 12px;
}
.bar-row,
label,
footer {
  display: flex;
  align-items: center;
  gap: 6px;
}
.bar-row {
  padding: 4px;
  cursor: grab;
  border-bottom: 1px solid var(--line);
}
.bar-row.target {
  box-shadow: inset 0 2px var(--green);
}
label,
.divider {
  flex: 1;
}
label {
  cursor: pointer;
  font-size: 0.8125rem;
}
.divider {
  border-top: 1px solid var(--muted);
}
footer {
  flex-wrap: wrap;
  margin-top: 12px;
}
</style>
