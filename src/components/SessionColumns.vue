<script setup>
import { onMounted, ref } from 'vue';
import { t } from '../preferences';
import { databaseNames } from '../connection-tree';
import { columnTitle } from '../session-columns';
import Icon from './AppIcon.vue';

const props = defineProps({
  engine: String,
  available: Array,
  layout: Array,
  save: Function,
});
const emit = defineEmits(['close']);
const dialog = ref(null);
const items = ref(props.layout.map((item) => ({ ...item })));
const dragging = ref(null);
const target = ref(null);
const failed = ref(false);
onMounted(() => dialog.value.showModal());

function reset() {
  items.value = props.available.map((name) => ({ name, visible: true }));
}
function move(from, to) {
  if (from == null || from === to) return;
  const [item] = items.value.splice(from, 1);
  items.value.splice(to, 0, item);
}
function start(event, index) {
  dragging.value = index;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', items.value[index].name);
}
function stop() {
  dragging.value = null;
  target.value = null;
}
function submit() {
  try {
    props.save(items.value);
    dialog.value.close();
  } catch {
    failed.value = true;
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="modal column-picker"
    aria-labelledby="columns-title"
    @close="emit('close')"
  >
    <div class="modal-heading">
      <h2 id="columns-title">{{ t('monitor.columns') }}</h2>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        @click="dialog.close()"
      >
        <Icon name="X" />
      </button>
    </div>
    <p>{{ t('monitor.columnsHint', { engine: databaseNames[engine] }) }}</p>
    <ol>
      <li
        v-for="(item, i) of items"
        :key="item.name"
        draggable="true"
        :data-column="item.name"
        :class="{ moving: dragging === i, target: target === i }"
        @dragstart="start($event, i)"
        @dragover.prevent="target = i"
        @drop.prevent="
          move(dragging, i);
          stop();
        "
        @dragend="stop"
      >
        <Icon
          name="GripVertical"
          :size="16"
        />
        <label
          ><input
            type="checkbox"
            v-model="item.visible"
          />
          {{ columnTitle(item.name, engine) }}</label
        >
        <button
          v-for="delta in [-1, 1]"
          :key="delta"
          class="icon-button"
          :disabled="!items[i + delta]"
          :aria-label="
            t(delta < 0 ? 'monitor.up' : 'monitor.down', {
              name: columnTitle(item.name, engine),
            })
          "
          @click="move(i, i + delta)"
        >
          <Icon
            :name="delta < 0 ? 'ChevronUp' : 'ChevronDown'"
            :size="15"
          />
        </button>
      </li>
    </ol>
    <p
      v-if="failed"
      role="alert"
    >
      {{ t('monitor.saveError') }}
    </p>
    <div class="modal-footer">
      <button
        class="button subtle compact"
        @click="reset"
      >
        {{ t('monitor.reset') }}
      </button>
      <button
        class="button secondary compact"
        @click="dialog.close()"
      >
        {{ t('common.cancel') }}
      </button>
      <button
        class="button primary compact"
        :disabled="!items.some((item) => item.visible)"
        @click="submit"
      >
        {{ t('monitor.save') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.column-picker[open] {
  display: flex;
  flex-direction: column;
  width: 510px;
  padding: 18px;
}
.modal-heading,
.modal-heading h2 {
  margin-bottom: 0;
}
ol {
  overflow: auto;
  padding: 0;
  margin: 12px 0;
}
li {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 2px 6px;
  cursor: grab;
  border-bottom: 1px solid var(--line);
}
li:hover,
.target {
  background: color-mix(in srgb, var(--green) 10%, transparent);
}
.target {
  outline: 1px solid var(--green);
  outline-offset: -1px;
}
.moving {
  opacity: 0.5;
}
li label {
  flex: 1;
  min-width: 0;
  cursor: pointer;
  overflow: hidden;
  font-size: 0.8125rem;
}
.modal-footer {
  margin-top: 0;
  padding-top: 12px;
  flex-wrap: wrap;
}
.modal-footer button:first-child {
  margin-right: auto;
}
</style>
