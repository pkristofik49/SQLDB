<script setup>
import { ref, watch, onBeforeUnmount } from 'vue';
import { t, messageText } from '../preferences';
import { api } from '../api';
const props = defineProps({ modelValue: Object });
const emit = defineEmits(['update:modelValue']);
const aliases = ref([]),
  directory = ref(''),
  loading = ref(false),
  loaded = ref(false),
  error = ref('');
let request = 0;
function update(key, value) {
  emit('update:modelValue', { ...props.modelValue, [key]: value });
}
watch(
  [
    () => props.modelValue.oracleMode,
    () => props.modelValue.oracleClientLibDir,
    () => props.modelValue.oracleConfigDir,
    () => props.modelValue.oracleConnectionType,
  ],
  () => {
    request++;
    aliases.value = [];
    directory.value = '';
    loading.value = false;
    loaded.value = false;
    error.value = '';
  },
);
onBeforeUnmount(() => request++);
async function load() {
  const current = ++request;
  loading.value = true;
  loaded.value = false;
  aliases.value = [];
  directory.value = '';
  error.value = '';
  try {
    const data = await api('/oracle/tns-aliases', {
      method: 'POST',
      body: {
        oracleClientLibDir: props.modelValue.oracleClientLibDir,
        oracleConfigDir: props.modelValue.oracleConfigDir,
      },
    });
    if (current !== request) return;
    aliases.value = data.aliases;
    directory.value = data.configDir;
    loaded.value = true;
  } catch (cause) {
    if (current === request) error.value = cause.message;
  } finally {
    if (current === request) loading.value = false;
  }
}
</script>
<template>
  <label class="field"
    >{{ t('connection.oracleConnectionType') }}
    <select
      :value="modelValue.oracleConnectionType || 'basic'"
      :aria-label="t('connection.oracleConnectionType')"
      @change="update('oracleConnectionType', $event.target.value)"
    >
      <option value="basic">{{ t('connection.oracleBasic') }}</option>
      <option value="tns">{{ t('connection.oracleTns') }}</option>
    </select>
  </label>
  <template v-if="modelValue.oracleConnectionType === 'tns'">
    <label class="field"
      >{{ t('connection.tnsDirectory') }}
      <input
        :value="modelValue.oracleConfigDir"
        maxlength="2000"
        placeholder="C:\Oracle\client\network\admin"
        @input="update('oracleConfigDir', $event.target.value)"
      />
    </label>
    <p class="field-help">{{ t('connection.tnsDirectoryHelp') }}</p>
    <button
      type="button"
      class="button secondary compact"
      :disabled="loading"
      @click="load"
    >
      {{ t(loading ? 'connection.tnsLoading' : 'connection.tnsLoad') }}
    </button>
    <label class="field"
      >{{ t('connection.tnsAlias') }}
      <input
        :value="modelValue.oracleTnsAlias"
        required
        maxlength="250"
        list="oracle-tns-aliases"
        placeholder="PRODUCTION"
        @input="update('oracleTnsAlias', $event.target.value)"
      />
      <datalist id="oracle-tns-aliases">
        <option
          v-for="alias in aliases"
          :key="alias"
          :value="alias"
        />
      </datalist>
    </label>
    <p class="field-help">{{ t('connection.tnsAliasHelp') }}</p>
    <p
      v-if="loaded"
      class="field-help tns-source"
    >
      {{ directory }} ·
      {{
        t(aliases.length ? 'connection.tnsCount' : 'connection.tnsEmpty', {
          count: aliases.length,
        })
      }}
    </p>
    <p
      v-if="error"
      role="alert"
      class="error-message"
    >
      {{ messageText(error) }}
    </p>
  </template>
</template>
