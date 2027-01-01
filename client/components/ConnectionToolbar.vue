<script setup>
import { computed } from 'vue';
import { t } from '../preferences';
import {
  defaultToolbar,
  isSeparator,
  toolbarItems,
} from '../../shared/connection-toolbar';
import Icon from './AppIcon.vue';
import PaneToggle from './PaneToggle.vue';

const props = defineProps({
  order: Array,
  foldersClosed: Boolean,
  connecting: Boolean,
});
const flat = defineModel('flat', { type: Boolean });
const fields = defineModel('fields', { type: Object });
const collapsed = defineModel('collapsed', { type: Boolean });
const emit = defineEmits(['folders', 'database', 'folder']);

const buttons = computed(() =>
  (props.order ?? defaultToolbar).map((key) => {
    if (key === 'view' && flat.value)
      return { key, icon: 'ListTree', label: 'connections.showTree' };
    if (key === 'folders' && props.foldersClosed && !flat.value)
      return { key, icon: 'ChevronsUpDown', label: 'toolbar.expand' };
    return { key, ...toolbarItems[key] };
  }),
);
function activate(key) {
  if (key === 'view') flat.value = !flat.value;
  else if (key === 'category' || key === 'location')
    fields.value = { ...fields.value, [key]: !fields.value[key] };
  else emit(key);
}
</script>
<template>
  <div class="connection-toolbar">
    <template
      v-for="{ key, icon, label } in buttons"
      :key="key"
    >
      <span
        v-if="isSeparator(key)"
        class="toolbar-separator"
        role="separator"
        aria-orientation="vertical"
      ></span>
      <span
        v-else-if="key === 'pane'"
        class="pane-controls"
      >
        <PaneToggle
          pane="connections"
          v-model="collapsed"
          :expand-label="t('layout.expandConnections')"
          :collapse-label="t('layout.collapseConnections')"
        />
      </span>
      <button
        v-else
        class="icon-button"
        :title="t(label)"
        :aria-label="t(label)"
        :aria-pressed="fields[key]"
        :disabled="
          (key === 'database' && connecting) || (key === 'folders' && flat)
        "
        @click="activate(key)"
      >
        <Icon
          :name="icon"
          :size="16"
        />
      </button>
    </template>
  </div>
</template>
