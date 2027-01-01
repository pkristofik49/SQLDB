<script setup>
import NetworkFields from '../../components/NetworkFields.vue';
defineOptions({ inheritAttrs: false });
const form = defineModel({ type: Object, required: true });
</script>
<template>
  <NetworkFields
    v-model="form"
    label="connection.database"
    placeholder="postgres"
    protocol="SSL"
  />
</template>
