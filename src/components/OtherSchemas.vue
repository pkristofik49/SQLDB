<script setup>
import { computed } from 'vue';
import Icon from './AppIcon.vue';
import SchemaObjects from './SchemaObjects.vue';
import { api } from '../api';
import { buildObjectTree } from '../explorer';
import { t, locale, messageText } from '../preferences';
const props = defineProps({
  cache: Object,
  sessionId: String,
  databaseType: String,
  search: String,
  selected: Object,
  disabled: Boolean,
});
const emit = defineEmits(['select', 'error']);
const trees = computed(() =>
  Object.fromEntries(
    Object.entries(props.cache.entries).map(([name, entry]) => [
      name,
      buildObjectTree(entry.objects || [], {
        databaseType: props.databaseType,
        search: props.search,
        locale: locale.value,
      }),
    ]),
  ),
);
async function load(target, path, apply) {
  const cache = props.cache,
    session = props.sessionId;
  target.loading = true;
  target.error = '';
  try {
    const data = await api(`/sessions/${session}/${path}`);
    if (props.cache === cache && props.sessionId === session) apply(data);
  } catch (error) {
    if (props.cache !== cache || props.sessionId !== session) return;
    target.error = error.message;
    if (error.status === 410) emit('error', error, session);
  } finally {
    target.loading = false;
  }
}
async function toggleOther() {
  const cache = props.cache;
  cache.open = !cache.open;
  if (!cache.open || cache.loading || cache.schemas !== null) return;
  await load(cache, 'schemas', (schemas) => {
    cache.schemas = schemas;
  });
}
async function toggleSchema(name) {
  const cache = props.cache;
  if (!cache.entries[name])
    cache.entries[name] = {
      open: false,
      objects: null,
      loading: false,
      error: '',
      closedGroups: new Set(),
    };
  const entry = cache.entries[name];
  entry.open = !entry.open;
  if (!entry.open || entry.loading || entry.objects !== null) return;
  await load(entry, `objects?schema=${encodeURIComponent(name)}`, (objects) => {
    entry.objects = objects;
    if (props.databaseType === 'oracle')
      for (const schema of buildObjectTree(objects, {
        databaseType: 'oracle',
      }))
        for (const group of schema.groups)
          entry.closedGroups.add(`${name}:${group.type}`);
  });
}
function toggleGroup(entry, key) {
  const groups = entry.closedGroups;
  groups.has(key) ? groups.delete(key) : groups.add(key);
}
</script>
<template>
  <div class="other-schemas">
    <button
      class="schema-heading"
      :aria-expanded="cache.open"
      :disabled="disabled"
      @click="toggleOther"
    >
      <Icon
        :name="cache.open ? 'ChevronDown' : 'ChevronRight'"
        :size="13"
      />
      <Icon
        name="FolderOpen"
        :size="14"
      />
      <strong>{{ t('explorer.otherSchemas') }}</strong>
    </button>
    <div
      v-if="cache.open"
      class="other-schema-list"
    >
      <p
        v-if="cache.loading"
        class="schema-message"
        role="status"
      >
        {{ t('explorer.loadingSchemas') }}
      </p>
      <p
        v-else-if="cache.error"
        class="schema-message error-text"
        role="alert"
      >
        {{ messageText(cache.error) }}
      </p>
      <p
        v-else-if="cache.schemas?.length === 0"
        class="schema-message"
      >
        {{ t('explorer.noOtherSchemas') }}
      </p>
      <div
        v-for="name in cache.schemas"
        :key="name"
        class="schema-group"
      >
        <button
          class="schema-heading"
          :aria-expanded="!!cache.entries[name]?.open"
          :disabled="disabled"
          @click="toggleSchema(name)"
        >
          <Icon
            :name="cache.entries[name]?.open ? 'ChevronDown' : 'ChevronRight'"
            :size="13"
          />
          <Icon
            name="Database"
            :size="14"
          />
          <strong>{{ name }}</strong><span>{{ t('explorer.schema') }}</span>
        </button>
        <template v-if="cache.entries[name]?.open">
          <p
            v-if="cache.entries[name].loading"
            class="schema-message"
            role="status"
          >
            {{ t('explorer.loading') }}
          </p>
          <p
            v-else-if="cache.entries[name].error"
            class="schema-message error-text"
            role="alert"
          >
            {{ messageText(cache.entries[name].error) }}
          </p>
          <template v-else>
            <SchemaObjects
              v-for="schema in trees[name]"
              :key="schema.name"
              :schema="schema"
              :closed-groups="cache.entries[name].closedGroups"
              :selected="selected"
              :disabled="disabled"
              @toggle-group="(key) => toggleGroup(cache.entries[name], key)"
              @select="(object) => emit('select', object)"
            />
            <p
              v-if="!trees[name]?.length"
              class="schema-message"
            >
              {{ search ? t('explorer.noMatches') : t('explorer.noObjects') }}
            </p>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>
