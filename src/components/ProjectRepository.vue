<script setup>
import { computed, ref, watch } from 'vue';
import { api } from '../api';
import { t, messageText } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({ project: Object, opening: Boolean });
defineEmits(['open']);
const busy = ref(false);
const cloned = ref(false);
const error = ref('');
const remote = computed(() => props.project.gitUrl);
const target = computed(() => props.project.gitDirectory);
const link = computed(() => /^https?:\/\//i.test(remote.value));
watch([remote, target, () => props.project.gitKey], () => {
  cloned.value = false;
  error.value = '';
});
async function clone() {
  const { id, gitUrl, gitDirectory, gitKey } = props.project;
  if (
    busy.value ||
    !confirm(t('projects.gitConfirm', { gitUrl, gitDirectory }))
  )
    return;
  busy.value = true;
  error.value = '';
  const current = () =>
    gitUrl === remote.value &&
    gitDirectory === target.value &&
    gitKey === props.project.gitKey;
  try {
    await api('/projects/' + id + '/clone', {
      method: 'POST',
      body: { gitUrl, gitDirectory, gitKey },
    });
    if (current()) cloned.value = true;
  } catch (cause) {
    if (current()) error.value = messageText(cause.message);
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
        v-if="remote && target && !cloned"
        class="button subtle compact"
        :disabled="busy"
        @click="clone"
      >
        <Icon
          :name="busy ? 'LoaderCircle' : 'ArrowDownToLine'"
          :class="{ spinning: busy }"
          :size="14"
        />
        {{ t(busy ? 'projects.gitCloning' : 'projects.gitClone') }}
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
      v-if="cloned"
      role="status"
    >
      {{ t('projects.gitDone') }}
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
