<script setup>
import { t } from '../preferences';
import Icon from './AppIcon.vue';

defineProps({
  account: Object,
  connected: Boolean,
  connecting: String,
  busy: Boolean,
  manage: Boolean,
});
defineEmits(['disconnect', 'edit', 'remove', 'add-proxies']);
</script>
<template>
  <div class="hierarchy-actions">
    <button
      v-if="manage && account.type === 'oracle' && !account.parentUserId"
      class="icon-button"
      :aria-label="t('hierarchy.addProxies', { name: account.username })"
      @click="$emit('add-proxies')"
    >
      <Icon
        name="ListTree"
        :size="13"
      />
    </button>
    <button
      class="icon-button account-disconnect"
      :title="t('connections.disconnectNamed', { name: account.name })"
      :aria-label="t('connections.disconnectNamed', { name: account.name })"
      :disabled="!!connecting || !connected"
      @click="$emit('disconnect', account.id)"
    >
      <Icon
        name="Unplug"
        :size="14"
      />
    </button>
    <button
      class="icon-button"
      :title="t('connections.editNamed', { name: account.name })"
      :aria-label="t('connections.editNamed', { name: account.name })"
      :disabled="!!connecting || busy"
      @click="$emit('edit')"
    >
      <Icon
        name="Pencil"
        :size="13"
      />
    </button>
    <button
      v-if="manage"
      class="icon-button danger-hover"
      :aria-label="t('connections.removeNamed', { name: account.name })"
      :disabled="busy"
      @click="$emit('remove', account)"
    >
      <Icon
        name="Trash2"
        :size="13"
      />
    </button>
  </div>
</template>
