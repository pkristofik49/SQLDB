<script setup>
import DatabaseIcon from './DatabaseIcon.vue';
import { accountSuffix } from '../connection-tree';

defineProps({ name: String, account: Object });
</script>

<template>
  <DatabaseIcon
    :type="account.type"
    :size="18"
  />
  <strong class="connection-label"
    ><span class="database-name">{{ name }}</span
    >{{ accountSuffix(account) }}</strong
  >
</template>
