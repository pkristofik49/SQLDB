<script setup>
import SlideBranch from './SlideBranch.vue';
import { ref, reactive, computed, onMounted } from 'vue';
import { t, messageText } from '../preferences';
import { api } from '../api';
import { projectAccountLabel } from '../connection-tree';
import Icon from './AppIcon.vue';
import DatabaseIcon from './DatabaseIcon.vue';
import ConnectionToggle from './ConnectionToggle.vue';
import AccountButton from './AccountButton.vue';
import PaneToggle from './PaneToggle.vue';
import ProjectModal from './ProjectModal.vue';
import ProjectRepository from './ProjectRepository.vue';
import '../projects.css';

defineOptions({ inheritAttrs: false });
const props = defineProps({
  groups: Array,
  states: Map,
  activeId: String,
  activeProject: String,
  connecting: String,
});
const collapsed = defineModel({ type: Boolean, required: true });
const selection = defineModel('selection', { type: Object });
const emit = defineEmits([
  'activate',
  'connect',
  'disconnect',
  'notify',
  'reopen',
  'files',
]);
const connected = (id) => !!props.states.get(id)?.sessionId;
const projects = defineModel('projects', { type: Array, required: true });
const expanded = reactive(new Set());
const draft = ref(null);
const error = ref('');
const loading = ref(false);
const opening = ref('');
const directoryError = ref(null);
const databases = computed(() =>
  props.groups
    .map((db) => ({
      id: db.id,
      name: db.name,
      type: db.type,
      accounts: db.users.flatMap((user) => [user, ...user.proxies]),
    }))
    .filter((db) => db.accounts.length),
);
const profiles = computed(() => {
  const map = new Map();
  for (const db of databases.value)
    for (const account of db.accounts) map.set(account.id, account);
  return map;
});
const items = computed(() =>
  projects.value.map((project) => ({
    ...project,
    accounts: project.connectionIds
      .map((id) => profiles.value.get(id))
      .filter(Boolean),
  })),
);
async function load() {
  loading.value = true;
  error.value = '';
  try {
    projects.value = await api('/projects');
  } catch (cause) {
    error.value = cause.message;
  } finally {
    loading.value = false;
  }
}
onMounted(load);
function toggleProject(id) {
  emit('reopen', id);
  if (expanded.has(id)) expanded.delete(id);
  else expanded.add(id);
}
async function openDirectory(project, git = false) {
  if (opening.value) return;
  opening.value = project.id;
  directoryError.value = null;
  try {
    await api(`/projects/${project.id}/open-directory`, {
      method: 'POST',
      body: { git },
    });
  } catch (cause) {
    directoryError.value = { id: project.id, message: cause.message };
  } finally {
    opening.value = '';
  }
}
function saved(project) {
  projects.value = [
    project,
    ...projects.value.filter((item) => item.id !== project.id),
  ];
  expanded.add(project.id);
  directoryError.value = null;
  collapsed.value = false;
  error.value = '';
  draft.value = null;
  emit('notify', 'projects.saved');
}
function removed(id) {
  projects.value = projects.value.filter((item) => item.id !== id);
  expanded.delete(id);
  draft.value = null;
  emit('notify', 'projects.removed');
}
</script>

<template>
  <section
    v-bind="$attrs"
    class="projects-pane"
    :class="{ collapsed }"
    aria-labelledby="projects-heading"
  >
    <div
      class="sidebar-section-heading"
      tabindex="0"
      :title="t('layout.movePane')"
    >
      <span id="projects-heading">{{ t('projects.heading') }}</span>
      <button
        class="icon-button"
        :aria-label="t('projects.new')"
        :title="t('projects.new')"
        :disabled="loading"
        @click="draft = {}"
      >
        <Icon
          name="Plus"
          :size="16"
        />
      </button>
      <PaneToggle
        v-model="collapsed"
        :expand-label="t('layout.expandProjects')"
        :collapse-label="t('layout.collapseProjects')"
      />
    </div>
    <div class="projects-content">
      <div
        v-if="error"
        class="schema-message"
        role="alert"
      >
        {{ messageText(error) }}
        <button
          class="button secondary compact"
          @click="load"
        >
          {{ t('common.retry') }}
        </button>
      </div>
      <div
        v-for="project in items"
        :key="project.id"
        class="project-item"
      >
        <div class="project-row">
          <button
            class="project-name"
            :aria-expanded="expanded.has(project.id)"
            :title="project.name"
            @click="toggleProject(project.id)"
          >
            <Icon
              :name="expanded.has(project.id) ? 'ChevronDown' : 'ChevronRight'"
              :size="14"
            />
            <strong>{{ project.name }}</strong>
          </button>
          <button
            v-if="project.directory || project.gitDirectory"
            class="icon-button"
            :aria-label="t('projects.filesNamed', { name: project.name })"
            :title="t('projects.files')"
            @click="emit('files', project.id)"
          >
            <Icon
              name="Files"
              :size="15"
            />
          </button>
          <button
            class="icon-button"
            :aria-label="t('projects.editNamed', { name: project.name })"
            :title="t('projects.edit')"
            @click="draft = project"
          >
            <Icon
              name="Pencil"
              :size="14"
            />
          </button>
        </div>
        <SlideBranch
          :open="expanded.has(project.id)"
          class="project-details"
        >
          <div
            v-if="project.patch || project.jiraUrl"
            class="project-meta"
          >
            <span v-if="project.patch">{{ project.patch }}</span>
            <a
              v-if="project.jiraUrl"
              :href="project.jiraUrl"
              :title="project.jiraUrl"
              target="_blank"
              rel="noopener noreferrer"
              >JIRA
              <Icon
                name="ExternalLink"
                :size="12"
            /></a>
          </div>
          <button
            v-if="project.directory"
            class="project-account project-folder"
            :aria-label="
              t('projects.openDirectory', { path: project.directory })
            "
            :title="project.directory"
            :disabled="!!opening"
            @click="openDirectory(project)"
          >
            <Icon
              name="FolderOpen"
              :size="14"
            />
            <span
              ><bdi dir="ltr">{{ project.directory }}</bdi></span
            >
            <Icon
              name="ExternalLink"
              :size="12"
            />
          </button>
          <ProjectRepository
            v-if="project.gitUrl || project.gitDirectory"
            :project="project"
            :opening="!!opening"
            @open="openDirectory(project, true)"
          />
          <div
            v-if="directoryError?.id === project.id"
            class="schema-message"
            role="alert"
          >
            {{ messageText(directoryError.message) }}
          </div>
          <div
            v-for="profile in project.accounts"
            :key="profile.id"
            class="project-row project-connection"
          >
            <AccountButton
              v-model="selection"
              :account-id="profile.id"
              :project-id="project.id"
              class="project-account"
              :class="{
                active:
                  activeProject === project.id &&
                  activeId === profile.id &&
                  connected(profile.id),
              }"
              :disabled="!!connecting"
              :title="projectAccountLabel(profile)"
              @activate="emit('activate', profile, { projectId: project.id })"
            >
              <DatabaseIcon :type="profile.type" />
              <span>{{ projectAccountLabel(profile) }}</span>
              <span
                v-if="connected(profile.id)"
                class="live-dot"
              ></span>
            </AccountButton>
            <div class="hierarchy-actions">
              <ConnectionToggle
                :name="projectAccountLabel(profile)"
                :connected="connected(profile.id)"
                :pending="connecting === profile.id"
                :disabled="!!connecting"
                @connect="emit('connect', profile)"
                @disconnect="emit('disconnect', profile.id)"
              />
            </div>
          </div>
          <button
            v-if="!project.accounts.length"
            class="project-account"
            @click="draft = project"
          >
            <Icon
              name="Plus"
              :size="13"
            />{{ t('projects.add') }}
          </button>
        </SlideBranch>
      </div>
    </div>
    <ProjectModal
      v-if="draft"
      :project="draft"
      :databases="databases"
      @close="draft = null"
      @saved="saved"
      @removed="removed"
    />
  </section>
</template>
