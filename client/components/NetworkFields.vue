<script setup>
import { t } from '../preferences';
const form = defineModel({ type: Object, required: true });
defineProps({ label: String, placeholder: String, protocol: String });
</script>
<template>
  <div class="host-row">
    <label class="field">
      {{ t('connection.host') }}
      <input
        v-model="form.host"
        required
        placeholder="localhost"
      />
    </label>
    <label class="field">
      {{ t('connection.port') }}
      <input
        v-model.number="form.port"
        type="number"
        min="1"
        max="65535"
        required
      />
    </label>
  </div>
  <div class="service-row">
    <label class="field">
      {{ t(label) }}
      <input
        v-model="form.database"
        required
        :placeholder="placeholder"
      />
    </label>
    <label class="check-field">
      <input
        v-model="form.ssl"
        type="checkbox"
      />
      {{ t('connection.secure') }}
      ({{ protocol }})
    </label>
  </div>
</template>
