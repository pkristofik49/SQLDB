<script setup>
import {
  engines,
  capabilities,
  connectionIdentity,
  cloneScope,
  endpointFields,
} from '../../shared/database-engines';
import {
  cloneDatabaseName,
  databaseNameTaken,
} from '../../shared/database-names';
import { adapterFor } from '../adapters.js';
import { connectionFields } from '../database-components';
import { confirmAction } from '../dialog';
import { t, messageText } from '../preferences';
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import Icon from './AppIcon.vue';
import DatabaseIcon from './DatabaseIcon.vue';
import UserPasswordField from './UserPasswordField.vue';
import OraclePassword from '../oracle/components/OraclePassword.vue';
import ConnectionTest from './ConnectionTest.vue';
import { databaseNames, parseProxySchemas } from '../connection-tree';

import { api } from '../api';
import { useDatabaseProbe } from '../database-probe';
const props = defineProps({
  draft: Object,
  catalog: { type: Array, default: () => [] },
  disabledEngines: { type: Array, default: () => [] },
  clonePasswordsOnTargetChange: Boolean,
  connected: Boolean,
  profile: Object,
  database: Object,
  mode: { type: String, required: true },
  deleteEntry: { type: Function, required: true },
  folders: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  locations: { type: Array, default: () => [] },
  defaultGroupId: { type: String, default: null },
});
const emit = defineEmits(['close', 'saved', 'clone']);
const labels = computed(() =>
  props.mode === 'user'
    ? {
        name: 'hierarchy.userName',
        save: 'hierarchy.userSave',
        title: props.profile ? 'hierarchy.userEdit' : 'hierarchy.userNew',
      }
    : {
        name: 'hierarchy.databaseName',
        save: 'hierarchy.databaseSave',
        title: props.profile
          ? 'hierarchy.databaseEdit'
          : 'hierarchy.databaseNew',
      },
);
const dialog = ref(null),
  saving = ref(false),
  error = ref('');
const createFile = ref(false);
const editingDatabase = props.mode === 'database' && !!props.profile;
const remoteActive = ref(null);
const locked = computed(
  () => editingDatabase && (props.connected || remoteActive.value !== false),
);
async function checkConnections() {
  if (!editingDatabase || props.connected) return;
  try {
    const status = await api(`/databases/${props.profile.id}/status`);
    remoteActive.value = status.connected;
  } catch (e) {
    remoteActive.value = null;
    error.value = e.message;
  }
}
const testing = ref(false);
function startTest() {
  if (props.mode === 'database') return check(true);
  const inputs = dialog.value.querySelectorAll(
    '#connection-form input:not([autofocus]):not([type=password]), ' +
      '#connection-form select',
  );
  for (const input of inputs) {
    if (input.id !== 'user-password' && !input.reportValidity()) return;
  }
  testing.value = true;
}
const fields = ref(null);
const password = ref(''),
  savePassword = ref(!!props.profile?.hasSavedPassword);
const userFeatures = props.mode === 'user' && capabilities[props.database.type];
const oraclePassword = ref(null);
const passwordRevision = ref(0);
function changePassword() {
  oraclePassword.value.show(props.profile, null, () => {
    password.value = '';
    passwordRevision.value++;
  });
}
const proxies = props.profile?.proxies ?? [];
const schemaNames = new Set(proxies.map((proxy) => proxy.proxySchema));
const initialDefaults = (props.draft ?? props.profile)?.userDefaults;
const defaultsEnabled = ref(!!initialDefaults);
const defaults = ref({
  readOnly: true,
  autoCommit: false,
  ...initialDefaults,
});
const proxyText = ref([...schemaNames].join('\n'));
const availableTypes = computed(() =>
  Object.keys(databaseNames).filter(
    (type) => props.profile || !props.disabledEngines.includes(type),
  ),
);
const firstType = availableTypes.value[0];
const disabled = computed(() =>
  props.disabledEngines.includes(form.value.type),
);
const form = ref({
  name: '',
  type: firstType,
  host: 'localhost',
  ...engines[firstType]?.defaults,
  database: '',
  username: '',
  filename: '',
  readOnly: true,
  autoCommit: false,
  ssl: false,
  color: 'green',

  groupId: props.defaultGroupId,
  categoryId: null,
  locationId: null,
  ...props.draft,
  ...props.database,
  ...(props.mode === 'user' ? { name: '', username: '' } : {}),
  ...(props.mode === 'user' && !props.profile
    ? props.database.userDefaults
    : {}),
  ...props.profile,
  ...(props.mode === 'user' && props.profile
    ? { name: props.profile.userLabel || props.profile.name }
    : {}),
});
const duplicateName = computed(
  () =>
    props.mode === 'database' &&
    databaseNameTaken(props.catalog, form.value.name, props.profile),
);
function cloneDatabase() {
  const source = form.value;
  const name = source.name.trim() || props.profile.name;
  emit('clone', {
    cloneFrom: props.profile.id,
    name: cloneDatabaseName(props.catalog, name),
    type: source.type,
    ...endpointFields(source),
    groupId: source.groupId,
    categoryId: source.categoryId,
    locationId: source.locationId,
    color: source.color,
    userDefaults: defaultsEnabled.value ? { ...defaults.value } : null,
  });
}
const cloneHint = computed(() => {
  if (!props.draft?.cloneFrom) return '';
  const source = props.catalog.find((d) => d.id === props.draft.cloneFrom);
  if (!source) return t('error.connectionMissing');
  if (!source.users?.length) return '';
  const scope = cloneScope(source, form.value, props);
  return t(`hierarchy.cloneScope.${scope}`);
});
const { file, result, feedback, checking, ready, check } = useDatabaseProbe(
  form,
  props.mode === 'database',
  createFile,
);

const savedForTarget = computed(
  () =>
    props.profile?.hasSavedPassword &&
    ['type', 'host', 'port', 'database', 'username', 'ssl'].every(
      (key) => form.value[key] === props.profile[key],
    ) &&
    JSON.stringify(connectionIdentity(form.value)) ===
      JSON.stringify(connectionIdentity(props.profile)),
);

watch(availableTypes, (types) => {
  if (props.mode !== 'database' || props.profile || !disabled.value) return;
  if (types.length) form.value.type = types[0];
});
watch(createFile, (enabled) => {
  form.value.readOnly = !enabled;
  error.value = '';
});
watch(
  () => form.value.filename,
  () => {
    error.value = '';
  },
);
watch(
  () => form.value.type,
  (type) => {
    createFile.value = false;
    error.value = '';
    const defaults = engines[type].defaults;
    for (const [key, value] of Object.entries(defaults)) {
      if (key === 'port' || form.value[key] === undefined)
        form.value[key] = value;
    }
  },
);
onMounted(() => {
  dialog.value.showModal();
  checkConnections();
  if (editingDatabase) window.addEventListener('focus', checkConnections);
});
watch(() => props.connected, checkConnections);
onBeforeUnmount(() => {
  window.removeEventListener('focus', checkConnections);
  password.value = '';
});
async function remove() {
  if (!props.profile || saving.value || locked.value) return;
  saving.value = true;
  error.value = '';
  try {
    if (await props.deleteEntry(props.mode, props.profile)) emit('close');
  } catch (e) {
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}
async function save() {
  if (duplicateName.value) return;
  if (!props.profile && disabled.value) return;
  saving.value = true;
  error.value = '';
  try {
    const body = {
      ...form.value,
      ...(createFile.value ? { createFile: true } : {}),
      savePassword:
        capabilities[form.value.type]?.credentials && savePassword.value,
    };
    if (body.savePassword && password.value !== '')
      body.password = password.value;
    delete body.users;
    delete body.proxies;
    if (props.mode === 'database') {
      body.userDefaults = defaultsEnabled.value ? defaults.value : null;
      const validate = adapterFor(body.type).connection.beforeSave;
      if (
        validate &&
        !(await validate({
          body,
          profile: props.profile,
          check,
          confirmAction,
          t,
          focus: () => fields.value?.focus?.(),
        }))
      )
        return;
    } else delete body.userDefaults;
    if (userFeatures?.proxyUsers) {
      const changes = await adapterFor(body.type).connection.proxyChanges({
        schemas: parseProxySchemas(proxyText.value),
        proxies,
        schemaNames,
        t,
        confirmAction,
      });
      if (changes === false) return;
      if (changes) body.proxyChanges = changes;
    }
    const base =
      props.mode === 'user'
        ? `/databases/${props.database.id}/users`
        : '/databases';
    const path = props.profile ? `${base}/${props.profile.id}` : base;
    const result = await api(path, {
      method: props.profile ? 'PUT' : 'POST',
      body,
    });
    password.value = '';
    emit('saved', result);
  } catch (e) {
    if (e.status === 409) await checkConnections();
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="modal connection-modal connection-settings"
    :data-mode="mode"
    :data-engine="form.type"
    aria-labelledby="connection-title"
    @cancel.prevent="!saving && emit('close')"
    @click="(e) => e.target === dialog && !saving && emit('close')"
  >
    <header class="modal-heading">
      <span class="modal-symbol"
        ><Icon
          name="Plug"
          :size="20"
      /></span>
      <div>
        <h2 id="connection-title">{{ t(labels.title) }}</h2>
        <p
          v-if="database"
          class="muted"
        >
          {{ database.name }}
        </p>
        <p
          v-else-if="cloneHint"
          class="muted"
          role="status"
        >
          {{ cloneHint }}
        </p>
      </div>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        :disabled="saving"
        @click="emit('close')"
      >
        <Icon name="X" />
      </button>
    </header>
    <form
      id="connection-form"
      @submit.prevent="save"
    >
      <h3
        v-if="mode === 'database'"
        class="full-row connection-section"
      >
        {{ t('hierarchy.basic') }}
      </h3>
      <div class="connection-identity">
        <label class="field">
          {{ t(labels.name) }}
          <input
            v-model="form.name"
            :aria-invalid="duplicateName"
            :placeholder="t('connection.namePlaceholder')"
            required
            maxlength="80"
            autofocus
          />
        </label>
        <label
          v-if="mode === 'database'"
          class="field"
        >
          {{ t('groups.database') }}
          <select
            v-model="form.groupId"
            :aria-label="t('groups.database')"
          >
            <option :value="null">{{ t('groups.ungrouped') }}</option>
            <option
              v-for="folder in folders"
              :key="folder.id"
              :value="folder.id"
            >
              {{ folder.name }}
            </option>
          </select>
        </label>
      </div>
      <template v-if="mode === 'database'">
        <label class="field">
          {{ t('connection.system') }}
          <span class="database-engine">
            <DatabaseIcon
              :type="form.type"
              :size="18"
              aria-hidden="true"
            />
            <select
              v-model="form.type"
              :disabled="!!profile"
              :title="profile ? t('hierarchy.typeLocked') : undefined"
            >
              <option
                v-for="type in availableTypes"
                :key="type"
                :value="type"
              >
                {{ databaseNames[type] }}
              </option>
            </select>
          </span>
        </label>
        <div class="connection-identity full-row">
          <label class="field">
            {{ t('categories.field') }}
            <select
              v-model="form.categoryId"
              :aria-label="t('categories.field')"
            >
              <option :value="null">{{ t('categories.none') }}</option>
              <option
                v-for="item in categories"
                :key="item.id"
                :value="item.id"
              >
                {{ item.name }}
              </option>
            </select>
          </label>
          <label class="field">
            {{ t('locations.field') }}
            <select
              v-model="form.locationId"
              :aria-label="t('locations.field')"
            >
              <option :value="null">{{ t('locations.none') }}</option>
              <option
                v-for="item in locations"
                :key="item.id"
                :value="item.id"
              >
                {{ item.name }}
              </option>
            </select>
          </label>
        </div>
        <h3
          id="technical-title"
          class="full-row connection-section"
        >
          {{ t('hierarchy.technical') }}
          <small
            v-if="connected || remoteActive"
            role="status"
          >
            {{ t('hierarchy.disconnectFirst') }}
          </small>
        </h3>
        <fieldset
          class="full-row technical-fields"
          aria-labelledby="technical-title"
          :disabled="locked"
        >
          <component
            :is="connectionFields[form.type]"
            ref="fields"
            v-model="form"
            v-model:create-file="createFile"
            :file="file"
            :profile="profile"
          />
        </fieldset>
      </template>
      <template v-else>
        <label
          v-if="capabilities[form.type]?.credentials"
          class="field username-field"
        >
          {{ t('connection.username') }}
          <input
            v-model="form.username"
            autocomplete="username"
            required
            :placeholder="t('connection.usernamePlaceholder')"
          />
        </label>
        <div
          v-if="capabilities[form.type]?.credentials"
          class="password-option"
        >
          <label class="check-field">
            <input
              v-model="savePassword"
              type="checkbox"
            />
            {{ t('connection.savePassword') }}
          </label>
          <UserPasswordField
            :key="passwordRevision"
            v-if="savePassword"
            v-model="password"
            :saved-user="savedForTarget ? profile : null"
            :saving="saving"
            @error="error = $event"
          />
          <p class="field-help">
            {{
              t(
                savePassword
                  ? 'connection.passwordStorageHelp'
                  : 'connection.passwordHelp',
              )
            }}
          </p>
          <p
            v-if="profile?.hasSavedPassword && !savePassword"
            class="field-help"
          >
            {{ t('connection.passwordRemoveHelp') }}
          </p>
        </div>
        <div
          v-if="userFeatures?.proxyUsers"
          class="full-row"
        >
          <label class="field">
            {{ t('hierarchy.userSchemas') }}
            <textarea
              v-model="proxyText"
              rows="4"
              placeholder="HR&#10;SALES&#10;REPORTING"
              spellcheck="false"
              autocapitalize="off"
              aria-describedby="proxy-schemas-help"
            ></textarea>
          </label>
          <p
            id="proxy-schemas-help"
            class="field-help"
          >
            {{ t('hierarchy.userSchemasHelp') }}
          </p>
        </div>
      </template>
      <div
        v-if="mode === 'database'"
        class="transaction-options full-row defaults"
      >
        <label>
          <input
            v-model="defaultsEnabled"
            type="checkbox"
          />
          <strong>{{ t('connection.defaults') }}</strong>
        </label>
        <label :class="{ inactive: !defaultsEnabled }">
          <strong>{{ t('connection.readOnly') }}</strong>
          <span class="switch">
            <input
              v-model="defaults.readOnly"
              type="checkbox"
              :disabled="!defaultsEnabled"
              :aria-label="t('connection.defaultReadOnly')"
            />
            <span></span>
          </span>
        </label>
        <label :class="{ inactive: !defaultsEnabled || defaults.readOnly }">
          <strong>{{ t('connection.autoCommit') }}</strong>
          <span class="switch">
            <input
              type="checkbox"
              :aria-label="t('connection.defaultCommit')"
              :disabled="!defaultsEnabled || defaults.readOnly"
              :checked="!defaults.readOnly && defaults.autoCommit"
              @change="defaults.autoCommit = $event.target.checked"
            />
            <span></span>
          </span>
        </label>
      </div>
      <div
        v-if="mode === 'user'"
        class="transaction-options full-row"
      >
        <label>
          <Icon
            name="ShieldCheck"
            :size="17"
          />
          <strong>{{ t('connection.readOnly') }}</strong>
          <span class="switch">
            <input
              v-model="form.readOnly"
              type="checkbox"
              :aria-label="t('connection.readOnly')"
            />
            <span></span>
          </span>
        </label>
        <label :class="{ inactive: form.readOnly }">
          <strong>{{ t('connection.autoCommit') }}</strong>
          <span class="switch">
            <input
              type="checkbox"
              :disabled="form.readOnly"
              :checked="!form.readOnly && form.autoCommit"
              :aria-label="t('connection.autoCommit')"
              aria-describedby="transaction-help"
              @change="form.autoCommit = $event.target.checked"
            />
            <span></span>
          </span>
        </label>
        <small
          id="transaction-help"
          :class="{ 'warning-text': !form.readOnly }"
        >
          {{
            t(
              form.readOnly
                ? 'connection.readOnlyHelp'
                : form.autoCommit
                  ? 'connection.writeWarning'
                  : 'connection.manualHelp',
            )
          }}
        </small>
      </div>
      <p
        v-if="disabled"
        class="full-row"
        role="status"
      >
        {{ t('error.engineDisabled') }}
      </p>
      <p
        v-if="feedback && !error"
        :class="['full-row', 'probe-feedback', result]"
        :role="result === 'failed' ? 'alert' : 'status'"
      >
        {{ messageText(feedback) }}
      </p>
      <p
        v-if="duplicateName"
        class="error-message"
        role="alert"
      >
        {{ t('error.databaseNameTaken') }}
      </p>
      <p
        v-else-if="error"
        class="error-message"
        role="alert"
      >
        {{ messageText(error) }}
      </p>
    </form>
    <footer class="modal-footer">
      <button
        v-if="profile"
        type="button"
        class="button danger-hover modal-delete"
        :disabled="saving || locked"
        :title="locked ? t('hierarchy.disconnectFirst') : undefined"
        @click="remove"
      >
        <Icon
          name="Trash2"
          :size="16"
        />
        {{ t('common.delete') }}
      </button>
      <div class="modal-tools">
        <button
          type="button"
          class="button secondary test-connection"
          :class="result"
          :aria-label="t('connection.test')"
          :title="t(createFile ? 'connection.testNewFile' : 'connection.test')"
          :disabled="
            disabled || saving || checking || (mode === 'database' && !ready)
          "
          @click="startTest"
        >
          <Icon
            :name="checking ? 'LoaderCircle' : 'Plug'"
            :class="{ spinning: checking }"
            :size="16"
          />
          <span>{{ t('connection.test') }}</span>
        </button>
        <button
          v-if="editingDatabase"
          type="button"
          class="button secondary clone-database"
          :aria-label="t('hierarchy.clone')"
          :title="t(disabled ? 'error.engineDisabled' : 'hierarchy.clone')"
          :disabled="saving || disabled || checking"
          @click="cloneDatabase"
        >
          <Icon
            name="Copy"
            :size="16"
          />
          <span>{{ t('hierarchy.clone') }}</span>
        </button>
        <button
          v-if="userFeatures?.passwordChange && profile"
          type="button"
          class="button secondary change-password"
          :aria-label="t('passwordChange.title')"
          :title="t('passwordChange.title')"
          :disabled="disabled || saving || form.username !== profile.username"
          @click="changePassword"
        >
          <Icon
            name="KeyRound"
            :size="16"
          />
          <span>{{ t('passwordChange.title') }}</span>
        </button>
      </div>
      <button
        type="button"
        class="button secondary"
        :disabled="saving"
        @click="emit('close')"
      >
        {{ t('common.cancel') }}
      </button>
      <button
        type="submit"
        form="connection-form"
        class="button primary"
        :disabled="saving || duplicateName || (!profile && disabled)"
      >
        <Icon
          :name="saving ? 'LoaderCircle' : 'Check'"
          :class="{ spinning: saving }"
          :size="16"
        />{{ saving ? t('connection.saving') : t(labels.save) }}
      </button>
    </footer>
  </dialog>
  <OraclePassword
    v-if="userFeatures?.passwordChange && profile"
    ref="oraclePassword"
  />
  <ConnectionTest
    v-if="testing"
    :profile="form"
    :user="mode === 'user'"
    :password="savePassword ? password : ''"
    :saved-user-id="savePassword && savedForTarget ? profile.id : undefined"
    @close="testing = false"
  />
</template>
