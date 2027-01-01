<script setup>
import { icons } from '../icons';
defineProps({ name: String, size: { type: Number, default: 18 } });
</script>
<template>
  <component
    :is="icons[name] || icons.Database"
    :size="size"
    :stroke-width="1.7"
    aria-hidden="true"
  />
</template>
