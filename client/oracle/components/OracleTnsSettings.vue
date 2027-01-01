<script setup>
import { ref, watch, onBeforeUnmount } from 'vue';
import { t, messageText } from '../../preferences';
import { api } from '../../api';
import OracleDirectoryField from './OracleDirectoryField.vue';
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
  <OracleDirectoryField
    :label="t('connection.tnsDirectory')"
    :help="t('connection.tnsDirectoryHelp')"
  >
    <input
      :value="modelValue.oracleConfigDir"
      maxlength="2000"
      placeholder="C:\Oracle\client\network\admin"
      @input="update('oracleConfigDir', $event.target.value)"
    />
  </OracleDirectoryField>
  <div class="alias-row">
    <label class="field">
      {{ t('connection.tnsAlias') }}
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
    <button
      type="button"
      class="button secondary compact"
      :disabled="loading"
      @click="load"
    >
      {{ t(loading ? 'connection.tnsLoading' : 'connection.tnsLoad') }}
    </button>
  </div>
  <div
    :class="{ 'full-row': modelValue.oracleMode !== 'thick' }"
    class="alias-info"
    aria-live="polite"
  >
    <p
      v-if="error"
      role="alert"
      class="error-message"
    >
      {{ messageText(error) }}
    </p>
    <p
      v-else-if="loaded"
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
      v-else
      class="field-help"
    >
      {{ t('connection.tnsAliasHelp') }}
    </p>
  </div>
</template>
