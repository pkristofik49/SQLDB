<script setup>
import { t, messageText } from '../preferences';
import {
  ref,
  computed,
  watch,
  nextTick,
  onMounted,
  onBeforeUnmount,
} from 'vue';
import Icon from './AppIcon.vue';
import DatabaseIcon from './DatabaseIcon.vue';
import UserPasswordField from './UserPasswordField.vue';
import DirectoryPicker from './DirectoryPicker.vue';
import { databaseNames, parseProxySchemas } from '../connection-tree';
import OracleTnsSettings from './OracleTnsSettings.vue';
import OracleDirectoryField from './OracleDirectoryField.vue';
import { isOracleTns, oracleTnsIdentity } from '../../shared/oracle-settings';
import { api } from '../api';
const props = defineProps({
  profile: Object,
  database: Object,
  mode: { type: String, required: true },
  deleteEntry: { type: Function, required: true },
  folders: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  defaultGroupId: { type: String, default: null },
});
const emit = defineEmits(['close', 'saved']);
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
const picking = ref(false);
const filenameInput = ref(null);
const password = ref(''),
  savePassword = ref(!!props.profile?.hasSavedPassword);
const oracleUser = props.mode === 'user' && props.database.type === 'oracle';
const proxies = props.profile?.proxies ?? [];
const schemaNames = new Set(proxies.map((proxy) => proxy.proxySchema));
const proxyText = ref([...schemaNames].join('\n'));
const form = ref({
  name: '',
  type: 'postgres',
  host: 'localhost',
  port: 5432,
  database: '',
  username: '',
  filename: '',
  readOnly: true,
  autoCommit: false,
  ssl: false,
  color: 'green',
  oracleMode: 'thin',
  oracleClientLibDir: '',
  oracleConnectionType: 'basic',
  oracleTnsAlias: '',
  oracleConfigDir: '',
  groupId: props.defaultGroupId,
  categoryId: null,
  ...props.database,
  ...(props.mode === 'user' ? { name: '', username: '' } : {}),
  ...props.profile,
  ...(props.mode === 'user' && props.profile
    ? { name: props.profile.userLabel || props.profile.name }
    : {}),
});
const savedForTarget = computed(
  () =>
    props.profile?.hasSavedPassword &&
    ['type', 'host', 'port', 'database', 'username', 'ssl'].every(
      (key) => form.value[key] === props.profile[key],
    ) &&
    JSON.stringify(oracleTnsIdentity(form.value)) ===
      JSON.stringify(oracleTnsIdentity(props.profile)),
);
const tns = computed(() => isOracleTns(form.value));
const fileDirectory = computed(() => {
  const path = form.value.filename.trim();
  return path.slice(
    0,
    Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1,
  );
});
function chooseDirectory(folder) {
  const name = form.value.filename.trim().slice(fileDirectory.value.length);
  const separator = folder.includes('\\') ? '\\' : '/';
  const prefix = folder.endsWith(separator) ? folder : folder + separator;
  form.value.filename = prefix + name;
  picking.value = false;
  nextTick(() => filenameInput.value?.focus());
}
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
    form.value.port = type === 'oracle' ? 1521 : 5432;
  },
);
onMounted(() => dialog.value.showModal());
onBeforeUnmount(() => {
  password.value = '';
});
async function remove() {
  if (!props.profile || saving.value) return;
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
  saving.value = true;
  error.value = '';
  try {
    const body = {
      ...form.value,
      ...(createFile.value ? { createFile: true } : {}),
      savePassword: form.value.type !== 'sqlite' && savePassword.value,
    };
    if (body.savePassword && password.value !== '')
      body.password = password.value;
    delete body.users;
    delete body.proxies;
    if (oracleUser) {
      const schemas = parseProxySchemas(proxyText.value);
      const selected = new Set(schemas);
      if (schemas.length !== selected.size) {
        error.value = t('hierarchy.duplicateProxy');
        return;
      }
      const add = schemas.filter((name) => !schemaNames.has(name));
      const remove = proxies
        .filter((proxy) => !selected.has(proxy.proxySchema))
        .map(({ id, proxySchema }) => ({ id, schema: proxySchema }));
      if (remove.length) {
        const names = remove.map((item) => item.schema).join('\n');
        if (!confirm(t('hierarchy.removeSchemas', { schemas: names }))) return;
      }
      if (add.length || remove.length) body.proxyChanges = { add, remove };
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
      <div class="connection-identity">
        <label class="field">
          {{ t(labels.name) }}
          <input
            v-model="form.name"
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
        <label
          v-if="mode === 'database'"
          class="field"
        >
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
      </div>
      <template v-if="mode === 'database'">
        <div class="field">
          <span id="engine-label">{{ t('connection.system') }}</span>
          <div
            class="database-options"
            role="group"
            aria-labelledby="engine-label"
          >
            <button
              v-for="(label, type) in databaseNames"
              :key="type"
              type="button"
              :class="[
                'database-option',
                type,
                { selected: form.type === type },
              ]"
              :aria-pressed="form.type === type"
              :disabled="!!profile && type !== profile.type"
              :title="
                profile && type !== profile.type
                  ? t('hierarchy.typeLocked')
                  : undefined
              "
              @click="form.type = type"
            >
              <DatabaseIcon
                :type="type"
                :size="19"
                aria-hidden="true"
              />
              {{ label }}
            </button>
          </div>
        </div>
        <template v-if="form.type === 'oracle'">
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
        </template>
        <div
          v-if="form.type === 'sqlite'"
          class="full-row"
        >
          <label
            v-if="!profile"
            class="check-field"
          >
            <input
              v-model="createFile"
              type="checkbox"
            />
            {{ t('connection.createFile') }}
          </label>
          <div class="alias-row">
            <label class="field">
              {{ t('connection.filename') }}
              <input
                ref="filenameInput"
                v-model="form.filename"
                required
                maxlength="2000"
                spellcheck="false"
                placeholder="C:\Data\databaze.sqlite"
              />
            </label>
            <button
              v-if="createFile"
              type="button"
              class="button secondary compact"
              :aria-label="t('projects.pickDirectory')"
              :title="t('projects.pickDirectory')"
              @click="picking = true"
            >
              <Icon
                name="FolderOpen"
                :size="16"
              />
              {{ t('projects.pickDirectory') }}
            </button>
          </div>
          <p class="field-help">
            {{
              t(
                createFile
                  ? 'connection.createFileHelp'
                  : 'connection.filenameHelp',
              )
            }}
          </p>
        </div>
        <template v-else-if="!tns">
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
              {{
                form.type === 'oracle'
                  ? t('connection.service')
                  : t('connection.database')
              }}
              <input
                v-model="form.database"
                required
                :placeholder="form.type === 'oracle' ? 'FREEPDB1' : 'postgres'"
              />
            </label>
            <label class="check-field">
              <input
                v-model="form.ssl"
                type="checkbox"
              />
              {{ t('connection.secure') }}
              {{ form.type === 'oracle' ? '(TCPS)' : '(SSL)' }}
            </label>
          </div>
        </template>
      </template>
      <template v-else>
        <label
          v-if="form.type !== 'sqlite'"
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
          v-if="form.type !== 'sqlite'"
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
          v-if="oracleUser"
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
        v-if="mode === 'user' || createFile"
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
        v-if="error"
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
        class="button danger-hover delete-entry"
        :disabled="saving"
        @click="remove"
      >
        <Icon
          name="Trash2"
          :size="16"
        />
        {{ t('common.delete') }}
      </button>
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
        :disabled="saving"
      >
        <Icon
          :name="saving ? 'LoaderCircle' : 'Check'"
          :class="{ spinning: saving }"
          :size="16"
        />{{ saving ? t('connection.saving') : t(labels.save) }}
      </button>
    </footer>
  </dialog>
  <DirectoryPicker
    v-if="picking"
    :initial="fileDirectory"
    @select="chooseDirectory"
    @close="picking = false"
  />
</template>
