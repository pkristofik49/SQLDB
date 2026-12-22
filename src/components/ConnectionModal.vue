<script setup>
import { t, messageText } from '../preferences';
import { ref, watch, onMounted } from 'vue';
import Icon from './AppIcon.vue';
import { api } from '../api';
const props = defineProps({ profile:Object });
const emit = defineEmits(['close','saved']);
const dialog = ref(null), saving = ref(false), error = ref('');
const form = ref({ name:'', type:'postgres', host:'localhost', port:5432, database:'', username:'', filename:'', readOnly:true, ssl:false, color:'green', oracleMode:'thin', oracleClientLibDir:'', ...props.profile });
watch(() => form.value.type, type => { form.value.port = type === 'oracle' ? 1521 : 5432; });
onMounted(() => dialog.value.showModal());
async function save() {
  saving.value = true; error.value = '';
  try {
    const result = await api(`/connections${props.profile ? `/${props.profile.id}` : ''}`, { method:props.profile ? 'PUT' : 'POST', body:form.value });
    emit('saved', result);
  } catch (e) { error.value = e.message; }
  finally { saving.value = false; }
}
</script>
<template>
  <dialog ref="dialog" class="modal connection-modal" aria-labelledby="connection-title" @cancel.prevent="!saving && emit('close')" @click="e => e.target === dialog && !saving && emit('close')">
    <header class="modal-heading"><div class="modal-symbol"><Icon name="Plug" :size="23" /></div><button class="icon-button" :aria-label="t('common.close')" :disabled="saving" @click="emit('close')"><Icon name="X" /></button></header>
    <h2 id="connection-title">{{ profile ? t('connections.edit') : t('connections.new') }}</h2>
    <p class="muted">{{ t('connection.subtitle') }}</p>
    <form @submit.prevent="save">
      <label class="field">{{ t('connection.name') }}<input v-model="form.name" :placeholder="t('connection.namePlaceholder')" required maxlength="80" autofocus /></label>
      <span class="field-label">{{ t('connection.system') }}</span>
      <div class="database-options"><button v-for="db in [{id:'postgres',label:'PostgreSQL',mark:'P'},{id:'oracle',label:'Oracle',mark:'O'},{id:'sqlite',label:'SQLite',mark:'S'}]" :key="db.id" type="button" :class="['database-option',db.id,{ selected:form.type === db.id }]" @click="form.type = db.id"><span class="db-mark">{{ db.mark }}</span>{{ db.label }}<span v-if="form.type === db.id" class="option-check"><Icon name="CircleCheck" :size="14" /></span></button></div>
      <template v-if="form.type !== 'sqlite'">
        <div class="form-row host-row"><label class="field">{{ t('connection.host') }}<input v-model="form.host" required placeholder="localhost" /></label><label class="field">{{ t('connection.port') }}<input v-model.number="form.port" type="number" min="1" max="65535" required /></label></div>
        <label class="field">{{ form.type === 'oracle' ? t('connection.service') : t('connection.database') }}<input v-model="form.database" required :placeholder="form.type === 'oracle' ? 'FREEPDB1' : 'postgres'" /></label>
        <label class="field">{{ t('connection.username') }}<input v-model="form.username" autocomplete="username" required :placeholder="t('connection.usernamePlaceholder')" /></label>
        <template v-if="form.type === 'oracle'">
          <label class="field">{{ t('connection.oracleMode') }}<select v-model="form.oracleMode" :aria-label="t('connection.oracleMode')"><option value="thin">{{ t('connection.thin') }}</option><option value="thick">{{ t('connection.thick') }}</option></select></label>
          <template v-if="form.oracleMode === 'thick'"><label class="field">{{ t('connection.clientDir') }}<input v-model="form.oracleClientLibDir" placeholder="C:\Oracle\instantclient_19_25" /></label><p class="field-help">{{ t('connection.clientHelp') }}</p></template>
          <p v-else class="field-help">{{ t('connection.thinHelp') }}</p>
        </template>
        <label class="check-field"><input v-model="form.ssl" type="checkbox" /> {{ t('connection.secure') }} {{ form.type === 'oracle' ? '(TCPS)' : '(SSL)' }}</label>
        <p class="field-help"><Icon name="KeyRound" :size="13" /> {{ t('connection.passwordHelp') }}</p>
      </template>
      <template v-else><label class="field">{{ t('connection.filename') }}<input v-model="form.filename" required placeholder="C:\Data\databaze.sqlite" /></label><p class="field-help">{{ t('connection.filenameHelp') }}</p></template>
      <div class="read-only-option"><Icon name="ShieldCheck" :size="21" /><div><strong>{{ t('connection.readOnly') }}</strong><small>{{ t('connection.readOnlyHelp') }}</small></div><label class="switch"><input v-model="form.readOnly" type="checkbox" :aria-label="t('connection.readOnly')" /><span></span></label></div>
      <p v-if="!form.readOnly" class="warning-text">{{ t('connection.writeWarning') }}</p>
      <p v-if="error" class="error-message" role="alert">{{ messageText(error) }}</p>
      <footer class="modal-footer"><button type="button" class="button secondary" :disabled="saving" @click="emit('close')">{{ t('common.cancel') }}</button><button type="submit" class="button primary" :disabled="saving"><Icon :name="saving ? 'LoaderCircle' : 'Check'" :class="{ spinning:saving }" :size="16" />{{ saving ? t('connection.saving') : t('connection.save') }}</button></footer>
    </form>
  </dialog>
</template>
