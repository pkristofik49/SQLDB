<script setup>
import { confirmAction } from '../dialog';
import { ref, computed, onMounted, watch } from 'vue';
import { t, messageText } from '../preferences';
import { api } from '../api';
import Icon from './AppIcon.vue';
import DatabaseIcon from './DatabaseIcon.vue';
import { accountLogin, databaseNames } from '../connection-tree';
import DirectoryPicker from './DirectoryPicker.vue';

const props = defineProps({ project: Object, databases: Array });
const emit = defineEmits(['close', 'saved', 'removed']);
const dialog = ref(null);
const name = ref(props.project.name ?? '');
const jiraUrl = ref(props.project.jiraUrl ?? '');
const patch = ref(props.project.patch ?? '');
const directory = ref(props.project.directory ?? '');
const gitUrl = ref(props.project.gitUrl ?? '');
const gitKey = ref(props.project.gitKey ?? '');
const ssh = computed(() => /^(ssh:\/\/|[\w.-]+@)/i.test(gitUrl.value));
const testing = ref(false);
const result = ref('');
const passed = ref(false);
watch([gitUrl, gitKey], () => {
  result.value = '';
  error.value = '';
});
async function testGit() {
  if (testing.value) return;
  testing.value = true;
  result.value = '';
  error.value = '';
  const url = gitUrl.value;
  const key = gitKey.value;
  try {
    await api('/projects/test-git', {
      method: 'POST',
      body: { gitUrl: url, gitKey: ssh.value ? key : '' },
    });
    passed.value = true;
    result.value = 'projects.gitAccessible';
  } catch (cause) {
    passed.value = false;
    result.value = cause.message;
  } finally {
    if (gitUrl.value !== url || gitKey.value !== key) result.value = '';
    testing.value = false;
  }
}
const gitDirectory = ref(props.project.gitDirectory ?? '');
const picking = ref('');
function chooseDirectory(path) {
  if (picking.value === 'key') gitKey.value = path;
  else if (picking.value === 'git') gitDirectory.value = path;
  else directory.value = path;
  picking.value = '';
  error.value = '';
}
const selected = ref(new Set(props.project.accounts?.map((item) => item.id)));
const search = ref('');
const busy = ref(false);
const error = ref('');
onMounted(() => dialog.value.showModal());

function accountLabel(account) {
  if (account.proxySchema) return accountLogin(account);
  const label = account.userLabel || account.name;
  if (account.type === 'sqlite' && label === account.databaseName)
    return t('common.localDatabase');
  return account.username && account.username !== label
    ? `${label} · ${account.username}`
    : label;
}
const matches = computed(() => {
  const query = search.value.trim().toLowerCase();
  if (!query) return props.databases;
  return props.databases.flatMap((db) => {
    if ([db.name, db.type].some((text) => text.toLowerCase().includes(query)))
      return [db];
    const accounts = db.accounts.filter((account) =>
      accountLabel(account).toLowerCase().includes(query),
    );
    return accounts.length ? [{ ...db, accounts }] : [];
  });
});
function allSelected(db) {
  return db.accounts.every((item) => selected.value.has(item.id));
}
function partiallySelected(db) {
  return (
    !allSelected(db) && db.accounts.some((item) => selected.value.has(item.id))
  );
}
function selectDatabase(db, checked) {
  for (const { id } of db.accounts) {
    if (checked) selected.value.add(id);
    else selected.value.delete(id);
  }
}
async function submit(remove = false) {
  if (busy.value || picking.value) return;
  const { id } = props.project;
  if (
    remove &&
    !(await confirmAction(t('projects.confirm', { name: props.project.name })))
  )
    return;
  error.value = '';
  busy.value = true;
  try {
    const path = id ? `/projects/${id}` : '/projects';
    if (remove) {
      await api(path, { method: 'DELETE' });
      emit('removed', id);
    } else {
      const saved = await api(path, {
        method: id ? 'PUT' : 'POST',
        body: {
          name: name.value,
          jiraUrl: jiraUrl.value,
          patch: patch.value,
          directory: directory.value,
          gitUrl: gitUrl.value,
          gitKey: ssh.value ? gitKey.value : '',
          gitDirectory: gitDirectory.value,
          connectionIds: [...selected.value],
        },
      });
      emit('saved', saved);
    }
  } catch (cause) {
    error.value = cause.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="modal project-modal"
    aria-labelledby="project-title"
    @cancel.prevent="!busy && emit('close')"
  >
    <header class="modal-heading">
      <h2 id="project-title">
        {{ t(project.id ? 'projects.edit' : 'projects.new') }}
      </h2>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        :disabled="busy"
        @click="emit('close')"
      >
        <Icon name="X" />
      </button>
    </header>
    <form @submit.prevent="submit()">
      <div class="project-fields">
        <label class="field">
          {{ t('projects.name') }}
          <input
            v-model.trim="name"
            maxlength="120"
            required
            autofocus
          />
        </label>
        <label class="field">
          {{ t('projects.patch') }}
          <input
            v-model.trim="patch"
            maxlength="180"
          />
        </label>
        <label class="field">
          {{ t('projects.jira') }}
          <input
            v-model.trim="jiraUrl"
            type="url"
            maxlength="2048"
            placeholder="https://jira.example.com/browse/ABC-123"
          />
        </label>
        <label class="field">
          {{ t('projects.gitUrl') }}
          <input
            v-model.trim="gitUrl"
            maxlength="2048"
            spellcheck="false"
            placeholder="https://git.example.com/team/repo.git"
          />
        </label>
      </div>
      <div
        v-if="gitUrl"
        class="field"
      >
        <label
          v-if="ssh"
          for="git-key"
          >{{ t('projects.gitKey') }}</label
        >
        <div class="project-directory-field">
          <input
            v-if="ssh"
            id="git-key"
            v-model.trim="gitKey"
            :placeholder="t('projects.gitDefaultKey')"
            maxlength="4096"
            spellcheck="false"
            autocomplete="off"
          />
          <button
            v-if="ssh"
            type="button"
            class="button secondary"
            :disabled="busy"
            @click="picking = 'key'"
          >
            <Icon
              name="KeyRound"
              :size="15"
            />
            {{ t('projects.pickKey') }}
          </button>
          <button
            type="button"
            class="button secondary"
            :disabled="testing || busy"
            @click="testGit"
          >
            {{ t(testing ? 'projects.gitTesting' : 'projects.gitTest') }}
          </button>
        </div>
        <small v-if="ssh && /\.ppk$/i.test(gitKey)">
          {{ t('projects.gitPuttyHelp') }}
        </small>
        <span
          v-if="result"
          :role="passed ? 'status' : 'alert'"
          :class="{ 'error-text': !passed }"
        >
          {{ passed ? t(result) : messageText(result) }}
        </span>
      </div>
      <div class="field">
        <label for="project-directory">{{ t('projects.directory') }}</label>
        <div class="project-directory-field">
          <input
            id="project-directory"
            v-model="directory"
            :title="directory"
            :placeholder="t('projects.directoryPath')"
            :disabled="busy"
            maxlength="4096"
            spellcheck="false"
            @input="error = ''"
          />
          <button
            v-if="directory"
            type="button"
            class="icon-button"
            :title="t('projects.detachDirectory')"
            :aria-label="t('projects.detachDirectory')"
            :disabled="busy"
            @click="
              directory = '';
              error = '';
            "
          >
            <Icon
              name="X"
              :size="15"
            />
          </button>
          <button
            type="button"
            class="button secondary"
            :disabled="busy"
            @click="picking = 'project'"
          >
            <Icon
              name="FolderOpen"
              :size="15"
            />
            {{ t('projects.pickDirectory') }}
          </button>
        </div>
      </div>
      <div class="field">
        <label for="git-directory">{{ t('projects.gitDirectory') }}</label>
        <div class="project-directory-field">
          <input
            id="git-directory"
            v-model="gitDirectory"
            :title="gitDirectory"
            :placeholder="t('projects.gitPlaceholder')"
            :disabled="busy"
            maxlength="4096"
            spellcheck="false"
            @input="error = ''"
          />
          <button
            type="button"
            class="button secondary"
            :disabled="busy"
            @click="picking = 'git'"
          >
            <Icon
              name="FolderOpen"
              :size="15"
            />
            {{ t('projects.pickGit') }}
          </button>
        </div>
        <small v-if="gitUrl">{{ t('projects.gitHelp') }}</small>
        <small v-if="gitUrl">{{ t('projects.gitBranchHelp') }}</small>
      </div>
      <fieldset class="project-picker">
        <legend>
          {{ t('projects.accounts') }}
          <span class="small-count">{{ selected.size }}</span>
        </legend>
        <input
          v-if="databases.length"
          v-model="search"
          type="search"
          :aria-label="t('projects.search')"
          :placeholder="t('projects.search')"
          @keydown.enter.prevent
        />
        <div class="project-options">
          <div
            v-if="!matches.length"
            class="schema-message"
          >
            {{ t(databases.length ? 'projects.noMatches' : 'projects.empty') }}
          </div>
          <div
            v-for="db in matches"
            :key="db.id"
            class="project-database"
          >
            <label>
              <input
                type="checkbox"
                :checked="allSelected(db)"
                :indeterminate="partiallySelected(db)"
                :aria-label="t('projects.selectAll', { name: db.name })"
                @change="selectDatabase(db, $event.target.checked)"
              />
              <DatabaseIcon
                :type="db.type"
                aria-hidden="true"
              />
              <strong>{{ db.name }}</strong>
              <small>{{ databaseNames[db.type] }}</small>
            </label>
            <label
              v-for="account in db.accounts"
              :key="account.id"
              :class="{ proxy: account.proxySchema }"
            >
              <input
                type="checkbox"
                v-model="selected"
                :value="account.id"
              />
              <Icon
                :name="account.proxySchema ? 'Layers' : 'KeyRound'"
                :size="13"
              />
              <span>{{ accountLabel(account) }}</span>
            </label>
          </div>
        </div>
      </fieldset>
      <p
        v-if="error"
        class="error-message"
        role="alert"
      >
        {{ messageText(error) }}
      </p>
      <footer class="modal-footer">
        <button
          v-if="project.id"
          type="button"
          class="button danger-hover modal-delete"
          :title="t('projects.remove')"
          :aria-label="t('projects.remove')"
          :disabled="busy || !!picking"
          @click="submit(true)"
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
          :disabled="busy"
          @click="emit('close')"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          class="button primary"
          :disabled="busy || picking || !name.trim()"
        >
          {{ t(busy ? 'connection.saving' : 'projects.save') }}
        </button>
      </footer>
    </form>
  </dialog>
  <DirectoryPicker
    v-if="picking"
    :keys="picking === 'key'"
    :initial="
      picking === 'key'
        ? ''
        : picking === 'git'
          ? gitDirectory || directory
          : directory
    "
    @close="picking = ''"
    @select="chooseDirectory"
  />
</template>
