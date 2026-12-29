<script setup>
import { ref } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';
defineProps({
  groups: Array,
  states: Map,
  activeId: String,
  connecting: String,
  manage: Boolean,
  busy: Function,
});
defineEmits([
  'connect',
  'edit-database',
  'add-user',
  'edit-user',
  'remove-database',
  'remove-user',
  'add-proxies',
]);
const collapsed = ref(new Set());
function toggle(id) {
  const next = new Set(collapsed.value);
  next.has(id) ? next.delete(id) : next.add(id);
  collapsed.value = next;
}
</script>
<template>
  <div class="connection-list hierarchical-connections">
    <section
      v-for="database in groups"
      :key="database.id"
      class="database-group"
      :data-database-id="database.id"
    >
      <header class="database-group-heading">
        <button
          class="database-group-toggle"
          :aria-expanded="!collapsed.has(database.id)"
          @click="toggle(database.id)"
        >
          <Icon
            :name="collapsed.has(database.id) ? 'ChevronRight' : 'ChevronDown'"
            :size="12"
          />
          <Icon
            name="Database"
            :size="15"
          />
          <span
            ><strong>{{ database.name }}</strong
            ><small>{{
              database.type === 'sqlite'
                ? database.filename
                : `${database.host}:${database.port}/${database.database}`
            }}</small></span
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
            :aria-label="t('hierarchy.editDatabase', { name: database.name })"
            :disabled="!!connecting || database.users.some((u) => busy(u.id))"
            @click="$emit('edit-database', database)"
          >
            <Icon
              name="Pencil"
              :size="13"
            />
          </button>
          <button
            class="icon-button danger-hover"
            :aria-label="t('hierarchy.removeDatabase', { name: database.name })"
            :disabled="!!connecting || database.users.some((u) => busy(u.id))"
            @click="$emit('remove-database', database)"
          >
            <Icon
              name="Trash2"
              :size="13"
            />
          </button>
        </div>
      </header>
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
              selected: activeId === user.id && states.get(user.id)?.sessionId,
            }"
          >
            <button
              v-if="user.proxies.length"
              class="icon-button user-proxy-toggle"
              :aria-expanded="!collapsed.has(user.id)"
              :aria-label="t('hierarchy.proxyToggle', { name: user.username })"
              @click="toggle(user.id)"
            >
              <Icon
                :name="collapsed.has(user.id) ? 'ChevronRight' : 'ChevronDown'"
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
                :aria-label="t('hierarchy.addProxies', { name: user.username })"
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
                :aria-label="t('connections.editNamed', { name: user.name })"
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
                :aria-label="t('connections.removeNamed', { name: user.name })"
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
                :aria-label="t('connections.removeNamed', { name: proxy.name })"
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
</template>
