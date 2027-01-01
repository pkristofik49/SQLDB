<script setup>
import { databaseNames } from '../connection-tree';
import { databaseMarks } from '../database-components';
import Icon from './AppIcon.vue';

defineProps({
  type: String,
  size: { type: Number, default: 16 },
});
</script>

<template>
  <svg
    v-if="databaseNames[type]"
    class="database-icon"
    :data-type="type"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="currentColor"
    role="img"
    :aria-label="databaseNames[type]"
  >
    <title>{{ databaseNames[type] }}</title>
    <component :is="databaseMarks[type]" />
  </svg>
  <Icon
    v-else
    name="Database"
    :size="size"
  />
</template>

<style>
.database-icon[data-type='sqlite'] {
  color: var(--icon-sqlite, #43d5cb);
}
.database-icon[data-type='postgres'] {
  color: var(--icon-postgres, #80baff);
}
.database-icon[data-type='oracle'] {
  color: var(--icon-oracle, #ff7468);
}
</style>
