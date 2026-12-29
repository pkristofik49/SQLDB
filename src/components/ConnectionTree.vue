<script setup>
import { ref, computed } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';
import { databaseAddress, databaseFolders } from '../connection-tree';
const props = defineProps({
  groups: Array,
  states: Map,
  activeId: String,
  connecting: String,
  manage: Boolean,
  busy: Function,
  folders: { type: Array, default: () => [] },
  moving: Boolean,
});
const emit = defineEmits([
  'connect',
  'edit-database',
  'add-user',
  'edit-user',
  'remove-database',
  'remove-user',
  'add-proxies',
  'edit-folder',
  'remove-folder',
  'add-database',
  'move-database',
]);
const tree = computed(() => databaseFolders(props.folders, props.groups));
const collapsed = ref(new Set());
const draggedId = ref(''),
  dropTarget = ref('');
const draggedDatabase = computed(() =>
  props.groups.find((database) => database.id === draggedId.value),
);
function canDrop(folder) {
  return (
    !props.moving &&
    draggedDatabase.value &&
    (draggedDatabase.value.groupId || null) !== folder.id
  );
}
function startDrag(event, database) {
  if (props.moving || !event.dataTransfer) return event.preventDefault();
  draggedId.value = database.id;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-sqldb-database', database.id);
}
function endDrag() {
  draggedId.value = '';
  dropTarget.value = '';
}
function dragOver(event, folder) {
  if (!canDrop(folder)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  dropTarget.value = folder.id || 'ungrouped';
}
function dragLeave(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) dropTarget.value = '';
}
function dropDatabase(event, folder) {
  if (
    !canDrop(folder) ||
    event.dataTransfer?.getData('application/x-sqldb-database') !==
      draggedId.value
  )
    return;
  event.preventDefault();
  const database = draggedDatabase.value;
  const next = new Set(collapsed.value);
  next.delete(`folder:${folder.id}`);
  collapsed.value = next;
  endDrag();
  emit('move-database', { database, groupId: folder.id });
}
function toggle(id) {
  const next = new Set(collapsed.value);
  next.has(id) ? next.delete(id) : next.add(id);
  collapsed.value = next;
}
function addDatabase(folder) {
  const next = new Set(collapsed.value);
  next.delete(`folder:${folder.id}`);
  collapsed.value = next;
  emit('add-database', folder.id);
}
</script>
<template>
  <div class="connection-list hierarchical-connections">
    <section
      v-for="folder in tree"
      :key="folder.id || 'ungrouped'"
      class="database-folder"
      :class="{
        'is-drop-target':
          dropTarget === (folder.id || 'ungrouped') && canDrop(folder),
      }"
      :data-group-id="folder.id || 'ungrouped'"
      @dragover="dragOver($event, folder)"
      @dragleave="dragLeave"
      @drop="dropDatabase($event, folder)"
    >
      <header class="database-folder-heading">
        <button
          class="database-folder-toggle"
          :title="canDrop(folder) ? t('groups.dropHere') : ''"
          :aria-expanded="!collapsed.has('folder:' + folder.id)"
          @click="toggle('folder:' + folder.id)"
        >
          <Icon
            :name="
              collapsed.has('folder:' + folder.id)
                ? 'ChevronRight'
                : 'ChevronDown'
            "
            :size="12"
          />
          <Icon
            name="FolderOpen"
            :size="15"
          />
          <strong>{{ folder.name || t('groups.ungrouped') }}</strong>
          <span class="small-count">{{ folder.databases.length }}</span>
        </button>
        <div
          v-if="manage"
          class="hierarchy-actions"
        >
          <button
            class="icon-button"
            :aria-label="
              t('groups.addDatabaseTo', {
                name: folder.name || t('groups.ungrouped'),
              })
            "
            @click="addDatabase(folder)"
          >
            <Icon
              name="Plus"
              :size="13"
            />
          </button>
          <template v-if="folder.id">
            <button
              class="icon-button"
              :aria-label="t('groups.editNamed', { name: folder.name })"
              @click="$emit('edit-folder', folder)"
            >
              <Icon
                name="Pencil"
                :size="13"
              />
            </button>
            <button
              class="icon-button danger-hover"
              :aria-label="t('groups.removeNamed', { name: folder.name })"
              @click="$emit('remove-folder', folder)"
            >
              <Icon
                name="Trash2"
                :size="13"
              />
            </button>
          </template>
        </div>
      </header>
      <div
        v-if="!collapsed.has('folder:' + folder.id)"
        class="folder-databases"
      >
        <p
          v-if="!folder.databases.length"
          class="hierarchy-empty"
        >
          {{ t('groups.empty') }}
        </p>
        <section
          v-for="database in folder.databases"
          :key="database.id"
          class="database-group"
          :data-database-id="database.id"
        >
          <header class="database-group-heading">
            <button
              class="database-group-toggle"
              :class="{ 'is-dragging': draggedId === database.id }"
              :draggable="!moving"
              :title="t('groups.dragDatabase', { name: database.name })"
              @dragstart="startDrag($event, database)"
              @dragend="endDrag"
              :aria-expanded="!collapsed.has(database.id)"
              @click="toggle(database.id)"
            >
              <Icon
                :name="
                  collapsed.has(database.id) ? 'ChevronRight' : 'ChevronDown'
                "
                :size="12"
              />
              <Icon
                name="Database"
                :size="15"
              />
              <span
                ><strong>{{ database.name }}</strong
                ><small>{{ databaseAddress(database) }}</small></span
              >
            </button>
            <div
              v-if="manage"
              class="hierarchy-actions"
            >
              <button
                class="icon-button"
                :title="t('hierarchy.userNew')"
                :aria-label="t('hierarchy.addUserTo', { name: database.name })"
                :disabled="!!connecting"
                @click="$emit('add-user', database)"
              >
                <Icon
                  name="Plus"
                  :size="13"
                />
              </button>
              <button
                class="icon-button"
                :aria-label="
                  t('hierarchy.editDatabase', { name: database.name })
                "
                :disabled="
                  !!connecting || database.users.some((u) => busy(u.id))
                "
                @click="$emit('edit-database', database)"
              >
                <Icon
                  name="Pencil"
                  :size="13"
                />
              </button>
              <button
                class="icon-button danger-hover"
                :aria-label="
                  t('hierarchy.removeDatabase', { name: database.name })
                "
                :disabled="
                  !!connecting || database.users.some((u) => busy(u.id))
                "
                @click="$emit('remove-database', database)"
              >
                <Icon
                  name="Trash2"
                  :size="13"
                />
              </button>
            </div>
          </header>
          <label
            v-if="manage"
            class="database-group-assignment"
          >
            <span>{{ t('groups.database') }}</span>
            <select
              :value="database.groupId || ''"
              :disabled="moving"
              :aria-label="t('groups.assignDatabase', { name: database.name })"
              @change="
                $emit('move-database', {
                  database,
                  groupId: $event.target.value,
                })
              "
            >
              <option value="">{{ t('groups.ungrouped') }}</option>
              <option
                v-for="item in folders"
                :key="item.id"
                :value="item.id"
              >
                {{ item.name }}
              </option>
            </select>
          </label>
          <div
            v-if="!collapsed.has(database.id)"
            class="database-users"
          >
            <p
              v-if="!database.users.length"
              class="hierarchy-empty"
            >
              {{ t('hierarchy.noUsers') }}
            </p>
            <div
              v-for="user in database.users"
              :key="user.id"
            >
              <div
                class="connection-item"
                :class="{
                  selected:
                    activeId === user.id && states.get(user.id)?.sessionId,
                }"
              >
                <button
                  v-if="user.proxies.length"
                  class="icon-button user-proxy-toggle"
                  :aria-expanded="!collapsed.has(user.id)"
                  :aria-label="
                    t('hierarchy.proxyToggle', { name: user.username })
                  "
                  @click="toggle(user.id)"
                >
                  <Icon
                    :name="
                      collapsed.has(user.id) ? 'ChevronRight' : 'ChevronDown'
                    "
                    :size="11"
                  />
                </button>
                <button
                  class="connection-select"
                  :disabled="!!connecting"
                  :title="user.name"
                  @click="$emit('connect', user)"
                >
                  <Icon
                    name="KeyRound"
                    :size="15"
                  />
                  <span class="connection-label"
                    ><strong>{{
                      user.hierarchical ? user.userLabel : user.name
                    }}</strong>
                    <small
                      >{{
                        {
                          oracle: 'Oracle',
                          postgres: 'PostgreSQL',
                          sqlite: 'SQLite',
                        }[user.type]
                      }}
                      · {{ user.username || t('common.localDatabase') }}</small
                    ></span
                  >
                  <Icon
                    v-if="connecting === user.id"
                    name="LoaderCircle"
                    class="spinning"
                    :size="13"
                  />
                  <span
                    v-else-if="states.get(user.id)?.sessionId"
                    class="live-dot"
                  ></span>
                </button>
                <div
                  v-if="manage"
                  class="hierarchy-actions"
                >
                  <button
                    v-if="database.type === 'oracle'"
                    class="icon-button"
                    :aria-label="
                      t('hierarchy.addProxies', { name: user.username })
                    "
                    @click="$emit('add-proxies', user)"
                  >
                    <Icon
                      name="ListTree"
                      :size="13"
                    />
                  </button>
                  <button
                    class="icon-button"
                    :disabled="busy(user.id)"
                    :aria-label="
                      t('connections.editNamed', { name: user.name })
                    "
                    @click="$emit('edit-user', { database, user })"
                  >
                    <Icon
                      name="Pencil"
                      :size="13"
                    />
                  </button>
                  <button
                    class="icon-button danger-hover"
                    :disabled="busy(user.id)"
                    :aria-label="
                      t('connections.removeNamed', { name: user.name })
                    "
                    @click="$emit('remove-user', user)"
                  >
                    <Icon
                      name="Trash2"
                      :size="13"
                    />
                  </button>
                </div>
              </div>
              <div
                v-if="user.proxies.length && !collapsed.has(user.id)"
                class="proxy-connections"
              >
                <div
                  v-for="proxy in user.proxies"
                  :key="proxy.id"
                  class="connection-item"
                  :class="{
                    selected:
                      activeId === proxy.id && states.get(proxy.id)?.sessionId,
                  }"
                >
                  <button
                    class="connection-select"
                    :disabled="!!connecting"
                    :title="proxy.name"
                    @click="$emit('connect', proxy)"
                  >
                    <Icon
                      name="Layers"
                      :size="14"
                    />
                    <span class="connection-label"
                      ><strong>{{ proxy.proxySchema }}</strong
                      ><small>{{
                        t('hierarchy.through', { name: user.username })
                      }}</small></span
                    >
                    <Icon
                      v-if="connecting === proxy.id"
                      name="LoaderCircle"
                      class="spinning"
                      :size="13"
                    />
                    <span
                      v-else-if="states.get(proxy.id)?.sessionId"
                      class="live-dot"
                    ></span>
                  </button>
                  <button
                    v-if="manage"
                    class="icon-button danger-hover"
                    :disabled="busy(proxy.id)"
                    :aria-label="
                      t('connections.removeNamed', { name: proxy.name })
                    "
                    @click="$emit('remove-user', proxy)"
                  >
                    <Icon
                      name="Trash2"
                      :size="13"
                    />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </section>
  </div>
</template>
