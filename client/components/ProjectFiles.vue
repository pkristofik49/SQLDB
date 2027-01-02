<script setup>
import { ref, reactive, computed, watch, nextTick } from 'vue';
import { t, locale, messageText } from '../preferences';
import { api } from '../api';
import { confirmAction } from '../dialog';
import FileLocationDialog from './FileLocationDialog.vue';
import { isSqlFile } from '../../shared/worksheet-name';
import Icon from './AppIcon.vue';
import PaneToggle from './PaneToggle.vue';
import '../project-files.css';

const emit = defineEmits(['open-file', 'notify']);
const props = defineProps({
  projects: { type: Array, default: () => [] },
  locations: Array,
  paths: Array,
  manageFile: Function,
  fileChange: Number,
});
const pane = computed(() => (props.locations ? 'locations' : 'files'));
const title = computed(() =>
  t(props.locations ? 'bar.locations' : 'projects.files'),
);
const heading = computed(() => pane.value + '-file-title');
const selected = defineModel({ type: String });
const collapsed = defineModel('collapsed', { type: Boolean });
const available = computed(() =>
  props.projects.filter((item) => item.directory || item.gitDirectory),
);
const project = computed(
  () =>
    available.value.find((item) => item.id === selected.value) ??
    available.value[0],
);
const tree = ref(null);
const defaults = ref([]);
const manual = ref([]);
const roots = computed(() => [...defaults.value, ...manual.value]);
const adding = ref(false);
const loadingLocations = ref(false);
const active = ref('');
const dialog = ref(null);
const preview = ref(null);
const sort = computed(
  () =>
    new Intl.Collator(locale.value, {
      numeric: true,
      sensitivity: 'base',
    }),
);

function pathKey(path) {
  const full = path.replaceAll('\\', '/');
  return /^(?:[a-z]:\/|\/\/)/i.test(full) ? full.toLowerCase() : full;
}
const openFiles = computed(
  () => new Set(props.paths?.filter(Boolean).map(pathKey)),
);
function isOpen(node) {
  return (
    !node.folder &&
    (openFiles.value.has(node.pathKey) || openFiles.value.has(node.resolvedKey))
  );
}
function root(path, git) {
  const name = path.split(/[\\/]/).filter(Boolean).pop() || path;
  return {
    name,
    git,
    path: '',
    id: git ? 'git:' : 'local:',
    folder: true,
    full: path,
    pathKey: pathKey(path).replace(/\/$/, ''),
    level: 1,
  };
}
function childKey(directory, name) {
  return pathKey(directory.replace(/[\\/]$/, '') + '/' + name);
}
function entry(parent, item, directory) {
  const path = parent.path ? parent.path + '/' + item.name : item.name;
  return {
    ...item,
    path,
    pathKey: childKey(parent.pathKey, item.name),
    // Windows can expand a short path when opening an existing file.
    resolvedKey: directory && childKey(directory, item.name),
    git: parent.git,
    location: parent.location,
    id: parent.id + '/' + item.name,
    level: parent.level + 1,
    parentId: parent.id,
  };
}
function endpoint(node) {
  return node.location
    ? '/locations/' + node.location + '/files'
    : '/projects/' + project.value.id + '/files';
}
function request(node, read = false, editor = false) {
  return api(endpoint(node), {
    method: 'POST',
    body: { git: node.git, path: node.path, read, editor },
  });
}
async function expand(node, reload = false) {
  node.open = true;
  if (node.loading || (node.children && !reload)) return;
  node.error = '';
  node.loading = true;
  try {
    const { entries, directory } = await request(node);
    entries.sort(
      (a, b) =>
        Number(b.folder) - Number(a.folder) ||
        sort.value.compare(a.name, b.name),
    );
    const open = new Map(
      node.children
        ?.filter((item) => item.open)
        .map((item) => [item.name, item]),
    );
    node.children = entries.map(
      (item) =>
        (item.folder && open.get(item.name)) || entry(node, item, directory),
    );
  } catch (error) {
    node.children = null;
    node.error = error.message;
  } finally {
    node.loading = false;
  }
}
function locationRoot({ id, name, path }) {
  return { ...root(path, false), id, name, location: id };
}
async function loadLocations() {
  loadingLocations.value = true;
  try {
    const list = await api('/locations');
    manual.value = list.map((item) => ({
      ...locationRoot(item),
      manual: true,
    }));
    if (!active.value) active.value = roots.value[0]?.id ?? '';
    for (const node of manual.value) expand(node);
  } catch {
    emit('notify', 'fileLocations.loadFailed');
  } finally {
    loadingLocations.value = false;
  }
}
if (props.locations) loadLocations();

function added(location) {
  adding.value = false;
  collapsed.value = false;
  manual.value.push({ ...locationRoot(location), manual: true });
  const node = manual.value.at(-1);
  expand(node);
  focus(node);
}
async function removeLocation(node) {
  if (!node.manual) return;
  const message = t('fileLocations.confirm', { name: node.name });
  if (!(await confirmAction(message, 'fileLocations.remove'))) return;
  try {
    await api('/locations/' + node.id, { method: 'DELETE' });
    manual.value = manual.value.filter((item) => item.id !== node.id);
    focus(roots.value[0]);
  } catch (error) {
    if (error.status === 404) await loadLocations();
    else emit('notify', 'projects.fileActionFailed');
  }
}
function loadRoots() {
  const current = project.value;
  defaults.value = [];
  active.value = '';
  if (props.locations) {
    defaults.value = props.locations.map(locationRoot);
  } else if (current) {
    const { directory, gitDirectory } = current;
    if (gitDirectory) defaults.value.push(root(gitDirectory, true));
    if (directory && directory !== gitDirectory)
      defaults.value.push(root(directory, false));
  }
  if (!roots.value.length) return;
  active.value = roots.value[0].id;
  for (const item of defaults.value) expand(item);
}
watch(
  [
    () => props.locations,
    () => project.value?.id,
    () => project.value?.directory,
    () => project.value?.gitDirectory,
  ],
  loadRoots,
  { immediate: true },
);

const rows = computed(() => {
  const result = [];
  function visit(node) {
    result.push(node);
    if (node.open) node.children?.forEach(visit);
  }
  roots.value.forEach(visit);
  return result;
});
async function refresh() {
  const folders = rows.value.filter((node) => node.open);
  if (!folders.length) {
    for (const item of roots.value) expand(item, true);
    return;
  }
  await Promise.all(folders.map((node) => expand(node, true)));
  if (!rows.value.some((node) => node.id === active.value))
    active.value = roots.value[0]?.id ?? '';
}
watch(
  [
    () => props.paths?.filter(Boolean).sort().join('\n'),
    () => props.fileChange,
  ],
  () => {
    if (roots.value.some((node) => node.open)) refresh();
  },
);
function select(node) {
  active.value = node.id;
  if (!node.folder) return;
  if (node.open) node.open = false;
  else expand(node);
}
function focus(node) {
  if (!node) return;
  active.value = node.id;
  nextTick(() => tree.value?.querySelector('[tabindex="0"]')?.focus());
}
function collapse() {
  roots.value.forEach((node) => {
    node.open = false;
    node.children = null;
  });
  focus(roots.value[0]);
}
function key(event, node, index) {
  const list = rows.value;
  switch (event.key) {
    case 'ArrowDown':
      focus(list[index + 1]);
      break;
    case 'ArrowUp':
      focus(list[index - 1]);
      break;
    case 'Home':
      focus(list[0]);
      break;
    case 'End':
      focus(list.at(-1));
      break;
    case 'ArrowRight':
      if (node.open) focus(node.children?.[0]);
      else if (node.folder) expand(node);
      break;
    case 'ArrowLeft':
      if (node.open) node.open = false;
      else focus(list.find((item) => item.id === node.parentId));
      break;
    case 'Enter':
      if (node.folder) select(node);
      else show(node);
      break;
    default:
      return;
  }
  event.preventDefault();
  event.stopPropagation();
}
const menu = ref(null);
const context = ref(null);
const actions = [
  ['open', 'projects.fileOpenAction', 'FileCode2'],
  ['delete', 'common.delete', 'Trash2'],
  ['rename', 'workspace.rename', 'Pencil'],
];
function showMenu(event, node) {
  if (node.folder) return;
  event.preventDefault();
  active.value = node.id;
  context.value = node;
  const popup = menu.value;
  const rect = event.currentTarget.getBoundingClientRect();
  const x = event.clientX || rect.left + 20;
  const y = event.clientY || rect.bottom;
  popup.showPopover();
  const left = Math.min(x, window.innerWidth - popup.offsetWidth - 6);
  const top = Math.min(y, window.innerHeight - popup.offsetHeight - 6);
  popup.style.left = Math.max(6, left) + 'px';
  popup.style.top = Math.max(6, top) + 'px';
  popup.querySelector('button').focus({ preventScroll: true });
}
function menuKey(event) {
  const buttons = [...menu.value.querySelectorAll('button')];
  const index = buttons.indexOf(event.target);
  const count = buttons.length;
  const next = {
    ArrowDown: (index + 1) % count,
    ArrowUp: (index + count - 1) % count,
    Home: 0,
    End: count - 1,
  }[event.key];
  if (next !== undefined) {
    event.preventDefault();
    buttons[next].focus();
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    menu.value.hidePopover();
    focus(context.value);
  }
}
async function choose(action) {
  menu.value.hidePopover();
  const node = context.value;
  if (action === 'open') return openFile(node);
  const url = endpoint(node);
  const matches = (path) =>
    path && [node.pathKey, node.resolvedKey].includes(pathKey(path));
  const send = (data) =>
    api(url, {
      method: 'POST',
      body: { git: node.git, path: node.path, ...data },
    });
  try {
    await props.manageFile(action, node.name, matches, send);
  } catch {
    emit('notify', 'projects.fileActionFailed');
  }
}
async function openFile(node) {
  if (node.folder || node.loading) return;
  const projectId = project.value?.id ?? '';
  node.loading = true;
  try {
    const data = await request(node, false, true);
    if (typeof data.sql !== 'string' || !data.file) throw new Error();
    emit('open-file', data, projectId, node.path);
  } catch (error) {
    emit(
      'notify',
      error.status === 400
        ? 'projects.filesOpenFailed'
        : 'projects.filesUnavailable',
    );
  } finally {
    node.loading = false;
  }
}
async function show(node) {
  if (node.folder) return;
  const state = reactive({
    name: node.name,
    path: node.path,
    loading: true,
    text: '',
    error: '',
  });
  preview.value = state;
  dialog.value.showModal();
  try {
    state.text = (await request(node, true)).text;
  } catch (error) {
    state.error = error.message;
  } finally {
    state.loading = false;
  }
}
function kind(name) {
  const ext = name.split('.').pop().toLowerCase();
  if (isSqlFile(name)) return 'sql';
  if (/^(js|mjs|ts)$/.test(ext)) return 'js';
  if (/^(xml|html|json|yaml|yml)$/.test(ext)) return 'data';
  if (/^(vue|css|py|java|sh)$/.test(ext)) return 'code';
  return 'plain';
}
const icons = {
  sql: 'Database',
  data: 'Braces',
  js: 'FileCode2',
  code: 'Code2',
  plain: 'File',
};
</script>

<template>
  <section
    class="project-files"
    :class="{ collapsed, 'location-files': locations }"
    :aria-label="title"
  >
    <header
      class="sidebar-section-heading"
      tabindex="0"
      :title="t('layout.movePane')"
    >
      <span>{{ title }}</span>
      <button
        v-if="locations"
        class="icon-button"
        :title="t('fileLocations.add')"
        :aria-label="t('fileLocations.add')"
        :disabled="loadingLocations"
        @click="adding = true"
      >
        <Icon
          name="Plus"
          :size="15"
        />
      </button>
      <button
        v-for="action in [
          ['projects.filesRefresh', 'RefreshCw', refresh],
          ['projects.filesCollapse', 'ChevronsDownUp', collapse],
        ]"
        :key="action[0]"
        class="icon-button"
        :title="t(action[0])"
        :aria-label="t(action[0])"
        :disabled="!roots.length || collapsed"
        @click="action[2]()"
      >
        <Icon
          :name="action[1]"
          :size="15"
        />
      </button>
      <PaneToggle
        v-model="collapsed"
        :pane="pane"
        :expand-label="
          t(locations ? 'layout.expandLocations' : 'layout.expandFiles')
        "
        :collapse-label="
          t(locations ? 'layout.collapseLocations' : 'layout.collapseFiles')
        "
      />
    </header>
    <template v-if="roots.length">
      <select
        v-if="project"
        :value="project.id"
        :aria-label="t('projects.filesProject')"
        @change="selected = $event.target.value"
      >
        <option
          v-for="item in available"
          :key="item.id"
          :value="item.id"
        >
          {{ item.name }}
        </option>
      </select>
      <div
        ref="tree"
        role="tree"
        :aria-label="project?.name ?? title"
        class="file-tree"
      >
        <template
          v-for="(node, index) in rows"
          :key="node.id"
        >
          <div :class="{ 'manual-location': node.manual }">
            <button
              role="treeitem"
              :aria-level="node.level"
              :aria-expanded="node.folder ? !!node.open : undefined"
              :aria-selected="node.id === active"
              :aria-description="
                isOpen(node) ? t('projects.fileOpen') : undefined
              "
              :tabindex="node.id === active ? 0 : -1"
              :style="{ '--depth': node.level - 1 }"
              :title="node.full || node.path"
              :class="{ root: node.level === 1 }"
              @keydown="key($event, node, index)"
              @click="select(node)"
              @dblclick="openFile(node)"
              @contextmenu="showMenu($event, node)"
              @keydown.shift.f10="showMenu($event, node)"
            >
              <Icon
                v-if="node.folder"
                :name="node.open ? 'ChevronDown' : 'ChevronRight'"
                :size="14"
              />
              <Icon
                v-else
                :name="icons[kind(node.name)]"
                :class="kind(node.name)"
                :size="14"
              />
              <span>{{ node.name }}</span>
              <Icon
                v-if="node.git && node.level === 1"
                name="GitBranch"
                :size="13"
              />
              <Icon
                v-if="node.loading"
                class="spinning"
                name="LoaderCircle"
                :size="13"
              />
              <i
                v-if="isOpen(node)"
                class="live-dot"
                aria-hidden="true"
                :title="t('projects.fileOpen')"
              ></i>
            </button>
            <button
              v-if="node.manual"
              class="icon-button danger-hover"
              :title="t('fileLocations.removeLabel', { name: node.name })"
              :aria-label="t('fileLocations.removeLabel', { name: node.name })"
              @click="removeLocation(node)"
            >
              <Icon
                name="Trash2"
                :size="14"
              />
            </button>
          </div>
          <div
            v-if="node.open && !node.loading && !node.children?.length"
            class="file-note"
            :style="{ '--depth': node.level }"
          >
            <button
              v-if="node.error"
              class="error-text"
              @click="expand(node)"
            >
              {{ messageText(node.error) }} {{ t('common.retry') }}
            </button>
            <span v-else>{{ t('projects.filesEmpty') }}</span>
          </div>
        </template>
      </div>
      <small>{{ t('projects.filesHint') }}</small>
    </template>
    <p
      v-else
      class="schema-message"
    >
      {{ t(locations ? 'projects.filesUnavailable' : 'projects.filesSetup') }}
    </p>
    <Teleport to="body">
      <FileLocationDialog
        v-if="adding"
        @added="added"
        @close="adding = false"
      />
    </Teleport>
    <div
      ref="menu"
      popover="auto"
      role="menu"
      class="file-menu"
      :aria-label="context?.name"
      @keydown.stop="menuKey"
    >
      <button
        v-for="[action, label, icon] in actions"
        :key="action"
        role="menuitem"
        tabindex="-1"
        :class="{ 'danger-hover': action === 'delete' }"
        @click="choose(action)"
      >
        <Icon
          :name="icon"
          :size="15"
        />
        {{ t(label) }}
      </button>
    </div>
    <dialog
      ref="dialog"
      class="modal file-preview"
      :aria-labelledby="heading"
      @close="preview = null"
    >
      <template v-if="preview">
        <header class="modal-heading">
          <h2 :id="heading">{{ preview.name }}</h2>
          <button
            class="icon-button"
            :aria-label="t('common.close')"
            @click="dialog.close()"
          >
            <Icon
              name="X"
              :size="17"
            />
          </button>
        </header>
        <small>{{ preview.path }}</small>
        <p
          v-if="preview.error"
          role="alert"
        >
          {{ messageText(preview.error) }}
        </p>
        <Icon
          v-else-if="preview.loading"
          name="LoaderCircle"
          class="spinning"
        />
        <pre
          v-else
          tabindex="0"
          >{{ preview.text }}</pre>
      </template>
    </dialog>
  </section>
</template>
