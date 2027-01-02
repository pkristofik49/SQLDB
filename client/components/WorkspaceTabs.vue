<script setup>
import { capabilities } from '../../shared/database-engines';
import { computed, ref, watchPostEffect } from 'vue';
import { t } from '../preferences';
import { worksheetTitle } from '../../shared/worksheet-name';
import { useTabOrder } from '../tab-order';
import { objectKinds } from '../explorer';
import { databaseNames } from '../connection-tree';
import DatabaseIcon from './DatabaseIcon.vue';
import Icon from './AppIcon.vue';

const props = defineProps({
  projects: Array,
  projectId: String,
  groups: Array,
  group: Object,
  tab: Object,
});
const emit = defineEmits([
  'reorder',
  'project',
  'group',
  'select',
  'rename',
  'close',
  'close-project',
  'close-group',
  'new',
  'monitor',
  'tests',
  'compare',
]);
const root = ref(null);
const { ordered, draggable } = useTabOrder((ids) => emit('reorder', ids));
const projectsList = computed(() => ordered('projects', props.projects, 'id'));
const connectionRow = computed(() => 'connections:' + props.projectId);
const connectionList = computed(() =>
  ordered(connectionRow.value, props.groups, 'orderId'),
);
function label(doc) {
  if (doc.tests) return 'utPLSQL';
  if (doc.compare) return t('compare.title');
  if (doc.monitor) return t('monitor.title');
  if (doc.object?.label)
    return [doc.object.label, doc.object.hint].filter(Boolean).join(' · ');
  return doc.object?.name ?? worksheetTitle(doc);
}
function title(doc) {
  if (doc.file)
    return [doc.connectionName, doc.filePath || worksheetTitle(doc) + '.sql']
      .filter(Boolean)
      .join(' · ');
  if (!doc.object) return doc.connectionName || t('editor.unassigned');
  const { schema, name, type } = doc.object;
  return `${schema}.${name} · ${type}`;
}
function closeLabel(doc) {
  return doc.object && doc === props.tab
    ? t('explorer.closeObject')
    : t('editor.closeNamed', { name: label(doc) });
}
function busy(doc) {
  return !!(doc.execution || doc.tests?.loading);
}
function scrollTabs(event) {
  const row = event.currentTarget;
  if (event.ctrlKey || event.metaKey || event.deltaX || event.shiftKey) return;
  if (row.scrollWidth <= row.clientWidth) return;
  event.preventDefault();
  const units = [1, 32, row.clientWidth];
  row.scrollLeft += event.deltaY * units[event.deltaMode];
}
function navigate(event) {
  if (!event.target.matches('[role=tab]')) return;
  const row = event.target.closest('[role=tablist]');
  const tabs = [...row.querySelectorAll('[role=tab]')];
  const index = tabs.indexOf(event.target);
  const target = {
    ArrowLeft: (index + tabs.length - 1) % tabs.length,
    ArrowRight: (index + 1) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  }[event.key];
  if (target === undefined) return;
  event.preventDefault();
  tabs[target].focus();
  tabs[target].click();
}
watchPostEffect(() => {
  if (!root.value || !props.tab || !props.group) return;
  for (const el of root.value.querySelectorAll('[aria-selected=true]')) {
    const row = el.closest('[role=tablist]');
    const item = el.closest('.query-tab') ?? el;
    const rect = item.getBoundingClientRect();
    const bounds = row.getBoundingClientRect();
    if (rect.left < bounds.left) row.scrollLeft += rect.left - bounds.left;
    else if (rect.right > bounds.right)
      row.scrollLeft += rect.right - bounds.right;
  }
});
</script>

<template>
  <div
    ref="root"
    class="workspace-tabs panel"
    @keydown="navigate"
  >
    <div
      class="project-tabs"
      role="tablist"
      :aria-label="t('workspace.projects')"
    >
      <div
        v-for="project in projectsList"
        :key="project.id"
        class="level-tab"
      >
        <button
          v-bind="draggable('projects', projectsList, 'id', project)"
          role="tab"
          :aria-selected="projectId === project.id"
          :tabindex="projectId === project.id ? 0 : -1"
          :title="project.name"
          @click="$emit('project', project.id)"
        >
          <Icon
            :name="project.id ? 'FolderOpen' : 'Layers'"
            :size="15"
          />
          <span>{{ project.name }}</span>
        </button>
        <button
          class="tab-close"
          @click="$emit('close-project', project)"
          :aria-label="t('editor.closeNamed', { name: project.name })"
          :title="t('editor.closeNamed', { name: project.name })"
        >
          <Icon
            name="X"
            :size="13"
          />
        </button>
      </div>
    </div>
    <div
      v-if="groups.length"
      class="connection-tabs"
      role="tablist"
      :aria-label="t('workspace.connections')"
    >
      <div
        v-for="item in connectionList"
        :key="item.key"
        class="level-tab"
      >
        <button
          v-bind="draggable(connectionRow, connectionList, 'orderId', item)"
          class="connection-tab"
          role="tab"
          :aria-selected="group === item"
          :tabindex="group === item ? 0 : -1"
          :title="item.name"
          @click="$emit('group', item)"
        >
          <DatabaseIcon
            v-if="item.type"
            :type="item.type"
          />
          <Icon
            v-else
            name="Unplug"
            :size="14"
          />
          <span>{{ item.name }}</span>
          <i
            :class="item.connected ? 'live-dot' : 'disconnected-dot'"
            :title="
              t(item.connected ? 'common.connected' : 'common.disconnected')
            "
          ></i>
          <Icon
            v-if="item.documents.some((doc) => doc.execution)"
            name="LoaderCircle"
            class="spinning"
            :size="12"
          />
        </button>
        <button
          class="tab-close"
          @click="$emit('close-group', item)"
          :aria-label="t('editor.closeNamed', { name: item.name })"
          :title="t('editor.closeNamed', { name: item.name })"
        >
          <Icon
            name="X"
            :size="13"
          />
        </button>
      </div>
    </div>
    <div
      v-if="group"
      class="document-row"
    >
      <div
        class="query-tabs"
        role="tablist"
        @wheel="scrollTabs"
        :aria-label="t('workspace.documents')"
      >
        <div
          v-for="doc in group.documents"
          :key="doc.id"
          v-bind="draggable('documents', group.documents, 'id', doc)"
          :class="['query-tab', { active: tab === doc }]"
          @mousedown.middle.prevent
          @auxclick.middle.prevent="!busy(doc) && $emit('close', doc)"
        >
          <button
            role="tab"
            :aria-selected="tab === doc"
            :tabindex="tab === doc ? 0 : -1"
            :title="title(doc)"
            @click="$emit('select', doc)"
            @dblclick="typeof doc.sql === 'string' && $emit('rename', doc)"
          >
            <Icon
              :name="
                doc.tests
                  ? 'FlaskConical'
                  : doc.compare
                    ? 'Columns2'
                    : doc.monitor
                      ? 'Activity'
                      : doc.object
                        ? objectKinds[doc.object.type]?.icon || 'FileCode2'
                        : 'Database'
              "
              :size="14"
            />
            <span>{{ label(doc) }}</span>
            <Icon
              v-if="doc.execution || doc.compare?.loading || doc.tests?.loading"
              name="LoaderCircle"
              class="spinning"
              :size="12"
            />
            <span
              v-else-if="doc.revision || doc.saving || doc.fileError"
              class="unsaved-dot"
              :class="{
                saving: doc.saving,
                'save-error': doc.saveFailed || doc.fileError,
              }"
              :title="
                doc.fileError
                  ? t('workspace.loadFailed')
                  : doc.saveFailed
                    ? t('workspace.saveFailed')
                    : doc.saving
                      ? t('workspace.saving')
                      : t('workspace.saved', {
                          file: doc.filePath || doc.file,
                        })
              "
            ></span>
          </button>
          <button
            class="tab-close"
            :disabled="busy(doc)"
            :aria-label="closeLabel(doc)"
            :title="closeLabel(doc)"
            @click="$emit('close', doc)"
          >
            <Icon
              name="X"
              :size="13"
            />
          </button>
        </div>
      </div>
      <button
        class="icon-button new-tab-button"
        :aria-label="t('editor.newQuery')"
        :title="t('editor.newTab')"
        @click="$emit('new')"
      >
        <Icon
          name="Plus"
          :size="16"
        />
      </button>
      <div class="spacer"></div>
      <button
        v-if="capabilities[group.type]?.utplsql"
        class="tests-open"
        aria-label="utPLSQL"
        :title="t(group.connected ? 'ut.title' : 'compare.connect')"
        :disabled="!group.connected"
        @click="$emit('tests')"
      >
        <Icon
          name="FlaskConical"
          :size="15"
        />
        <span>utPLSQL</span>
      </button>
      <button
        class="compare-open"
        :aria-label="t('compare.title')"
        :title="t(group.connected ? 'compare.hint' : 'compare.connect')"
        :disabled="!group.connected"
        @click="$emit('compare')"
      >
        <Icon
          name="Columns2"
          :size="15"
        />
        <span>{{ t('compare.title') }}</span>
      </button>
      <button
        v-if="capabilities[group.type]?.sessionBrowser"
        class="monitor-open"
        :aria-label="t('monitor.title')"
        :title="t(group.connected ? 'monitor.title' : 'monitor.connect')"
        :disabled="!group.connected"
        @click="$emit('monitor')"
      >
        <Icon
          name="Activity"
          :size="15"
        />
        <span>{{ t('monitor.title') }}</span>
      </button>
      <span class="editor-dialect">{{
        databaseNames[tab.databaseType] || 'SQL'
      }}</span>
    </div>
  </div>
</template>
