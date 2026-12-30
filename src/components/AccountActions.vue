<script setup>
import { t } from '../preferences';
import Icon from './AppIcon.vue';
import ConnectionToggle from './ConnectionToggle.vue';

defineProps({
  account: Object,
  connected: Boolean,
  connecting: String,
  busy: Boolean,
  manage: Boolean,
});
defineEmits(['connect', 'disconnect', 'edit', 'remove', 'add-proxies']);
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
    <ConnectionToggle
      :name="account.name"
      :connected="connected"
      :disabled="!!connecting"
      @connect="$emit('connect', account)"
      @disconnect="$emit('disconnect', account.id)"
    />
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
