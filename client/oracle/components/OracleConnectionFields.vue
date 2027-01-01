<script setup>
import { computed } from 'vue';
import { t } from '../../preferences';
import NetworkFields from '../../components/NetworkFields.vue';
import { isOracleTns } from '../../../shared/oracle/settings.js';
import OracleTnsSettings from './OracleTnsSettings.vue';
import OracleDirectoryField from './OracleDirectoryField.vue';
defineOptions({ inheritAttrs: false });
const form = defineModel({ type: Object, required: true });
const tns = computed(() => isOracleTns(form.value));
</script>
<template>
  <div>
    <label class="field">
      {{ t('connection.oracleMode') }}
      <select
        v-model="form.oracleMode"
        :aria-label="t('connection.oracleMode')"
      >
        <option value="thin">{{ t('connection.thin') }}</option>
        <option value="thick">{{ t('connection.thick') }}</option>
      </select>
    </label>
    <p
      v-if="form.oracleMode !== 'thick'"
      class="field-help"
    >
      {{ t('connection.thinHelp') }}
    </p>
  </div>
  <label class="field">
    {{ t('connection.oracleConnectionType') }}
    <select
      v-model="form.oracleConnectionType"
      :aria-label="t('connection.oracleConnectionType')"
    >
      <option value="basic">{{ t('connection.oracleBasic') }}</option>
      <option value="tns">{{ t('connection.oracleTns') }}</option>
    </select>
  </label>
  <OracleDirectoryField
    v-if="form.oracleMode === 'thick'"
    :class="{ 'full-row': !tns }"
    :label="t('connection.clientDir')"
    :help="t('connection.clientHelp')"
  >
    <input
      v-model="form.oracleClientLibDir"
      placeholder="C:\Oracle\instantclient_19_25"
    />
  </OracleDirectoryField>
  <OracleTnsSettings
    v-if="tns"
    v-model="form"
  />
  <NetworkFields
    v-else
    v-model="form"
    label="connection.service"
    placeholder="FREEPDB1"
    protocol="TCPS"
  />
</template>
