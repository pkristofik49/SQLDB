<script setup>
import SlideBranch from './SlideBranch.vue';
import { databaseLabel } from '../../shared/database-label';
import { ref, computed } from 'vue';
import { locale, t } from '../preferences';
import Icon from './AppIcon.vue';
import DatabaseIcon from './DatabaseIcon.vue';
import FlatAccountLabel from './FlatAccountLabel.vue';
import AccountActions from './AccountActions.vue';
import AccountButton from './AccountButton.vue';
import ConnectionToggle from './ConnectionToggle.vue';
import {
  accountLogin,
  databaseFolders,
  databaseNames,
  liveConnectionIds,
  accountSuffix,
  userLabel,
} from '../connection-tree';
const props = defineProps({
  groups: Array,
  states: Map,
  activeId: String,
  connecting: String,
  connectingDatabase: String,
  flat: Boolean,
  fields: Object,
  settings: Object,
  busy: Function,
  folders: { type: Array, default: () => [] },
  moving: Boolean,
});
const emit = defineEmits([
  'activate',
  'connect',
  'disconnect',
  'connect-database',
  'disconnect-database',
  'edit-database',
  'add-user',
  'edit-user',
  'remove-database',
  'remove-user',
  'open-proxy',
  'edit-folder',
  'remove-folder',
  'add-database',
  'move-database',
]);
const tree = computed(() =>
  databaseFolders(props.flat ? [] : props.folders, props.groups, locale.value),
);
const selection = defineModel('selection', { type: Object });
const labels = computed(() => {
  const {
    databaseCategories,
    databaseLocations,
    databaseLabel: template,
  } = props.settings ?? {};
  const lookup = (items) => new Map(items?.map(({ id, name }) => [id, name]));
  const categories = lookup(databaseCategories);
  const locations = lookup(databaseLocations);
  const result = new Map();
  for (const db of props.groups) {
    const category = props.fields.category && categories.get(db.categoryId);
    const location = props.fields.location && locations.get(db.locationId);
    result.set(db.id, databaseLabel(template, db.name, category, location));
  }
  return result;
});
function flatLabel(database, account) {
  return labels.value.get(database.id) + accountSuffix(account);
}
const collapsed = ref(new Set());
const folderKeys = computed(() => tree.value.map(({ id }) => 'folder:' + id));
const foldersClosed = computed(() =>
  folderKeys.value.every((key) => collapsed.value.has(key)),
);
function toggleFolders() {
  if (props.flat) return;
  const next = new Set(collapsed.value);
  for (const key of folderKeys.value) {
    if (foldersClosed.value) next.delete(key);
    else next.add(key);
  }
  collapsed.value = next;
}
defineExpose({ foldersClosed, toggleFolders });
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
function userDescription(user) {
  const account = user.username || t('common.localDatabase');
  return `${userLabel(user)} ${databaseNames[user.type]} · ${account}`;
}
function addDatabase(folder) {
  const next = new Set(collapsed.value);
  next.delete(`folder:${folder.id}`);
  collapsed.value = next;
  emit('add-database', folder.id);
}
</script>
<template>
  <div
    class="connection-list hierarchical-connections"
    :class="{ 'flat-connections': flat }"
  >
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
      <header
        v-if="!flat"
        class="database-folder-heading"
      >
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
        <div class="hierarchy-actions">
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
      <SlideBranch
        :open="flat || !collapsed.has('folder:' + folder.id)"
        :class="{ 'folder-databases': !flat }"
      >
        <p
          v-if="!flat && !folder.databases.length"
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
          <header
            v-if="!flat"
            class="database-group-heading"
          >
            <button
              class="database-group-toggle"
              :class="{ 'is-dragging': draggedId === database.id }"
              :draggable="!moving"
              :title="t('groups.dragDatabase', { name: database.name })"
              @dragstart="startDrag($event, database)"
              @dragend="endDrag"
              :aria-expanded="
                database.users.length ? !collapsed.has(database.id) : undefined
              "
              @click="database.users.length && toggle(database.id)"
            >
              <Icon
                v-if="database.users.length"
                :name="
                  collapsed.has(database.id) ? 'ChevronRight' : 'ChevronDown'
                "
                :size="12"
              />
              <DatabaseIcon
                :type="database.type"
                :size="18"
              />
              <strong :title="labels.get(database.id)">{{
                labels.get(database.id)
              }}</strong>
            </button>
            <div class="hierarchy-actions">
              <label
                class="icon-button database-group-assignment"
                :title="t('groups.assignDatabase', { name: database.name })"
              >
                <Icon
                  name="FolderOpen"
                  :size="13"
                />
                <select
                  :value="database.groupId || ''"
                  :disabled="moving"
                  :aria-label="
                    t('groups.assignDatabase', { name: database.name })
                  "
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
              <button
                class="icon-button"
                :title="
                  t(
                    database.users.length
                      ? 'hierarchy.userNew'
                      : 'hierarchy.noUsers',
                  )
                "
                :aria-label="t('hierarchy.addUserTo', { name: database.name })"
                :disabled="!!connecting"
                @click="$emit('add-user', database)"
              >
                <Icon
                  name="Plus"
                  :size="13"
                />
              </button>
              <ConnectionToggle
                :engine="database.type"
                database
                :name="database.name"
                :connected="!!liveConnectionIds(database, states).length"
                :disabled="!!connecting || !database.users.length"
                :pending="connectingDatabase === database.id"
                @connect="$emit('connect-database', database)"
                @disconnect="$emit('disconnect-database', database)"
              />
              <button
                class="icon-button"
                :title="t('hierarchy.editDatabase', { name: database.name })"
                :aria-label="
                  t('hierarchy.editDatabase', { name: database.name })
                "
                :disabled="!!connecting"
                @click="$emit('edit-database', database)"
              >
                <Icon
                  name="Pencil"
                  :size="13"
                />
              </button>
              <button
                class="icon-button danger-hover"
                :title="
                  liveConnectionIds(database, states).length
                    ? t('hierarchy.disconnectFirst')
                    : t('hierarchy.removeDatabase', { name: database.name })
                "
                :aria-label="
                  t('hierarchy.removeDatabase', { name: database.name })
                "
                :disabled="!!connecting"
                @click="$emit('remove-database', database)"
              >
                <Icon
                  name="Trash2"
                  :size="13"
                />
              </button>
            </div>
          </header>
          <SlideBranch
            :open="
              !!database.users.length && (flat || !collapsed.has(database.id))
            "
            :class="{ 'database-users': !flat }"
          >
            <div
              v-for="user in database.users"
              :key="user.id"
            >
              <div
                class="connection-item"
                :class="{
                  active:
                    activeId === user.id && states.get(user.id)?.sessionId,
                }"
              >
                <button
                  v-if="!flat && user.proxies.length"
                  class="icon-button user-proxy-toggle"
                  :aria-expanded="!collapsed.has('user:' + user.id)"
                  :aria-label="
                    t('hierarchy.proxyToggle', { name: user.username })
                  "
                  @click="toggle('user:' + user.id)"
                >
                  <Icon
                    :name="
                      collapsed.has('user:' + user.id)
                        ? 'ChevronRight'
                        : 'ChevronDown'
                    "
                    :size="11"
                  />
                </button>
                <AccountButton
                  v-model="selection"
                  :account-id="user.id"
                  class="connection-select"
                  :disabled="!!connecting"
                  :title="flat ? flatLabel(database, user) : user.name"
                  :aria-label="
                    flat ? flatLabel(database, user) : userDescription(user)
                  "
                  @activate="$emit('activate', user, database.id)"
                >
                  <FlatAccountLabel
                    v-if="flat"
                    :name="labels.get(database.id)"
                    :account="user"
                  />
                  <template v-else>
                    <Icon
                      name="KeyRound"
                      :size="14"
                    />
                    <strong class="connection-label">{{
                      userLabel(user)
                    }}</strong>
                  </template>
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
                </AccountButton>
                <AccountActions
                  :account="user"
                  :connected="!!states.get(user.id)?.sessionId"
                  :connecting="connecting"
                  :busy="busy(user.id)"
                  @connect="$emit('connect', $event)"
                  @disconnect="$emit('disconnect', $event)"
                  @edit="$emit('edit-user', { database, user })"
                  @remove="$emit('remove-user', $event)"
                  @add-proxies="$emit('open-proxy', { user })"
                />
              </div>
              <SlideBranch
                :open="
                  !!user.proxies.length &&
                  (flat || !collapsed.has('user:' + user.id))
                "
                :class="{ 'proxy-connections': !flat }"
              >
                <div
                  v-for="proxy in user.proxies"
                  :key="proxy.id"
                  class="connection-item"
                  :class="{
                    active:
                      activeId === proxy.id && states.get(proxy.id)?.sessionId,
                  }"
                >
                  <AccountButton
                    v-model="selection"
                    :account-id="proxy.id"
                    class="connection-select"
                    :disabled="!!connecting"
                    :title="flat ? flatLabel(database, proxy) : proxy.name"
                    :aria-label="
                      flat ? flatLabel(database, proxy) : accountLogin(proxy)
                    "
                    @activate="$emit('activate', proxy, database.id)"
                  >
                    <FlatAccountLabel
                      v-if="flat"
                      :name="labels.get(database.id)"
                      :account="proxy"
                    />
                    <template v-else>
                      <Icon
                        name="Layers"
                        :size="14"
                      />
                      <strong class="connection-label proxy-login"
                        ><span>{{ proxy.username }}</span
                        >[<span>{{ proxy.proxySchema }}</span
                        >]</strong
                      >
                    </template>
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
                  </AccountButton>
                  <AccountActions
                    :account="proxy"
                    :connected="!!states.get(proxy.id)?.sessionId"
                    :connecting="connecting"
                    :busy="busy(proxy.id)"
                    @connect="$emit('connect', $event)"
                    @disconnect="$emit('disconnect', $event)"
                    @edit="$emit('open-proxy', { user, proxy })"
                    @remove="$emit('remove-user', $event)"
                  />
                </div>
              </SlideBranch>
            </div>
          </SlideBranch>
        </section>
      </SlideBranch>
    </section>
  </div>
</template>
