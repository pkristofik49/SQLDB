<script setup>
import { confirmAction } from '../dialog';
import { computed, ref, watch } from 'vue';
import { api } from '../api';
import { t, messageText } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({ project: Object, opening: Boolean });
defineEmits(['open']);
const busy = ref(false);
const repository = ref(false);
const matches = ref(false);
const branch = ref('');
const done = ref('');
const checking = ref(false);
const error = ref('');
const remote = computed(() => props.project.gitUrl);
const target = computed(() => props.project.gitDirectory);
const link = computed(() => /^https?:\/\//i.test(remote.value));
const patch = computed(() => props.project.patch);
let revision = 0;
watch(
  [remote, target, patch, () => props.project.gitKey],
  async () => {
    const request = ++revision;
    done.value = '';
    error.value = '';
    repository.value = false;
    branch.value = '';
    checking.value = !!(remote.value && target.value);
    if (!checking.value) return;
    try {
      const info = await api('/projects/' + props.project.id + '/git-branch');
      if (request !== revision) return;
      repository.value = info.repository;
      matches.value = info.matches;
      branch.value = info.branch || '';
    } catch (cause) {
      if (request === revision) error.value = messageText(cause.message);
    } finally {
      if (request === revision) checking.value = false;
    }
  },
  { immediate: true },
);
async function applyGit() {
  const { id, gitUrl, gitDirectory, gitKey, patch } = props.project;
  const switching = repository.value;
  const prompt = switching
    ? 'projects.gitSwitchConfirm'
    : patch
      ? 'projects.gitClonePatch'
      : 'projects.gitConfirm';
  const actionLabel = switching ? 'projects.gitSwitch' : 'projects.gitClone';
  const message = t(prompt, { gitUrl, gitDirectory, patch });
  if (busy.value || !(await confirmAction(message, actionLabel, false))) return;
  const request = revision;
  busy.value = true;
  error.value = '';
  done.value = '';
  try {
    const action = switching ? 'git-switch' : 'clone';
    const info = await api('/projects/' + id + '/' + action, {
      method: 'POST',
      body: { gitUrl, gitDirectory, gitKey, patch },
    });
    if (request !== revision) return;
    repository.value = true;
    matches.value = true;
    branch.value = info.branch;
    done.value = switching ? 'projects.gitSwitched' : 'projects.gitDone';
  } catch (cause) {
    if (request === revision) error.value = messageText(cause.message);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="project-git">
    <div class="repo-row">
      <Icon
        name="GitBranch"
        :size="14"
      />
      <a
        v-if="link"
        :href="remote"
        :title="remote"
        target="_blank"
        rel="noopener noreferrer"
      >
        <bdi dir="ltr">{{ remote }}</bdi>
      </a>
      <span
        v-else
        :title="remote"
        ><bdi dir="ltr">{{ remote || 'Git' }}</bdi></span
      >
      <button
        v-if="remote && target && !checking && !repository"
        class="button subtle compact"
        :disabled="busy"
        @click="applyGit"
      >
        <Icon
          :name="busy ? 'LoaderCircle' : 'ArrowDownToLine'"
          :class="{ spinning: busy }"
          :size="14"
        />
        {{ t(busy ? 'projects.gitCloning' : 'projects.gitClone') }}
      </button>
    </div>
    <div
      v-if="repository"
      class="repo-row"
    >
      <Icon
        name="GitBranch"
        :size="14"
      />
      <span :title="branch"
        ><bdi dir="ltr">{{ branch || 'HEAD' }}</bdi></span
      >
      <button
        v-if="patch && !matches"
        class="button subtle compact"
        :disabled="busy"
        @click="applyGit"
      >
        {{ t(busy ? 'projects.gitSwitching' : 'projects.gitSwitch') }}
      </button>
    </div>
    <button
      v-if="target"
      class="project-account project-folder"
      :aria-label="t('projects.openDirectory', { path: target })"
      :title="target"
      :disabled="opening"
      @click="$emit('open')"
    >
      <Icon
        name="FolderOpen"
        :size="14"
      />
      <span
        ><bdi dir="ltr">{{ target }}</bdi></span
      >
    </button>
    <p
      v-if="error"
      class="error-text"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="done"
      role="status"
    >
      {{ t(done) }}
    </p>
  </div>
</template>
<style scoped>
.project-git {
  padding: 4px;
  font-size: 0.75rem;
  color: var(--muted);
}
.repo-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.repo-row a,
.repo-row span {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  direction: rtl;
  text-align: left;
  unicode-bidi: isolate;
}
.repo-row a,
[role='status'] {
  color: var(--green);
}
.repo-row button {
  padding: 4px;
  font-size: 0.75rem;
}
.project-git p {
  margin: 4px 0;
}
</style>
