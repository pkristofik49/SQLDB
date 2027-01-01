<script setup>
import { ref } from 'vue';
import { t } from '../preferences';
import { objectKinds, engines } from '../../shared/explorer-options';
import DatabaseIcon from './DatabaseIcon.vue';
import Icon from './AppIcon.vue';

const types = defineModel({ type: Object, required: true });
const props = defineProps({ saving: Boolean, separate: Boolean });
const dragged = ref('');
const target = ref('');
function move(key, index) {
  const order = [...types.value.order];
  const from = order.indexOf(key);
  if (props.saving || from < 0 || index < 0 || index >= order.length) return;
  order.splice(from, 1);
  order.splice(index, 0, key);
  types.value = { ...types.value, order };
}
function toggle(key) {
  const hidden = new Set(types.value.hidden);
  if (hidden.has(key)) hidden.delete(key);
  else hidden.add(key);
  types.value = { ...types.value, hidden: [...hidden] };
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
  <div class="type-settings">
    <strong>{{ t('settings.types') }}</strong>
    <p>{{ t('settings.typesHelp') }}</p>
    <div
      v-for="(key, index) in types.order"
      :key="key"
      :class="{ target: target === key }"
      :draggable="!saving"
      @dragstart="start($event, key)"
      @dragend="stop"
      @dragover.prevent="target = key"
      @drop.prevent="
        move(dragged, index);
        stop();
      "
    >
      <Icon
        name="GripVertical"
        :size="14"
      />
      <label>
        <input
          type="checkbox"
          :checked="
            !types.hidden.includes(
              !separate && key === 'PACKAGE BODY' ? 'PACKAGE' : key,
            )
          "
          :disabled="saving || (!separate && key === 'PACKAGE BODY')"
          @change="toggle(key)"
        />
        <Icon
          :name="objectKinds[key].icon"
          :size="15"
        />
        {{ t(objectKinds[key].labelKey) }}
      </label>
      <DatabaseIcon
        v-for="db in engines(key)"
        :key="db"
        :type="db"
      />
      <button
        v-for="step in [-1, 1]"
        :key="step"
        :aria-label="
          t(step < 0 ? 'settings.up' : 'settings.down') +
          ' · ' +
          t(objectKinds[key].labelKey)
        "
        :disabled="
          saving || index + step < 0 || index + step >= types.order.length
        "
        @click="move(key, index + step)"
      >
        <Icon
          :name="step < 0 ? 'ChevronUp' : 'ChevronDown'"
          :size="14"
        />
      </button>
    </div>
  </div>
</template>
<style scoped>
.type-settings {
  font-size: 0.875rem;
}
p {
  color: var(--muted);
  margin: 6px 0 12px;
}
.type-settings > div,
label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.type-settings > div {
  border-top: 1px solid var(--line);
  cursor: grab;
  padding: 4px 0;
}
.target {
  background: color-mix(in srgb, var(--green) 18%, transparent);
}
label {
  flex: 1;
  cursor: pointer;
}
input {
  accent-color: var(--green);
}
button {
  padding: 4px;
}
button:hover {
  color: var(--green);
}
</style>
