<script setup>
import { databaseNames } from '../connection-tree';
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
    <rect
      v-if="type === 'oracle'"
      x="2"
      y="6"
      width="20"
      height="12"
      rx="6"
      fill="none"
      stroke="currentColor"
      stroke-width="3.5"
    />
    <path
      v-else-if="type === 'sqlite'"
      d="M22.5 1C13.2 1.5 6 6 5 15.1L1.7 21a1.1 1.1 0 0 0 2 1
         C7 15.3 12.1 9.6 18 5.1A51 51 0 0 0 8 18
         Q14 17.7 17.2 13H13l5.8-2.6Q21.7 6.1 22.5 1Z"
    />
    <g v-else-if="type === 'postgres'">
      <path
        d="M7.1 4.1C2.5 2 .3 4.5 1 8.3L2.3 15
           C2.8 17.4 4.7 17 7 14.6C5.1 11.6 4.4 7.3 7.1 4.1Z
           M16.9 4.1C21.5 2 23.7 4.5 23 8.3L21.7 15
           C21.2 17.4 19.3 17 17 14.6C18.9 11.6 19.6 7.3 16.9 4.1Z"
      />
      <path
        fill-rule="evenodd"
        d="M12 2C5.2 2 5.6 10 9 14L10 19
           C10.8 23.7 17.6 23.1 17.6 18.4A1.1 1.1 0 0 0 15.4 18.4
           C15.4 20.3 13.1 20.3 13.4 18.3L14 14
           C18.6 9.8 18.6 2 12 2Z
           M8.1 9a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0-2.2 0
           M13.7 9a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0-2.2 0"
      />
    </g>
  </svg>
  <Icon
    v-else
    name="Database"
    :size="size"
  />
</template>

<style>
.database-icon[data-type='sqlite'] {
  color: #43d5cb;
}
.database-icon[data-type='postgres'] {
  color: #80baff;
}
.database-icon[data-type='oracle'] {
  color: #ff7468;
}
:root[data-theme='light'] .database-icon[data-type='sqlite'] {
  color: #007d78;
}
:root[data-theme='light'] .database-icon[data-type='postgres'] {
  color: #28609b;
}
:root[data-theme='light'] .database-icon[data-type='oracle'] {
  color: #c53828;
}
</style>
