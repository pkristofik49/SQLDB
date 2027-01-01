<script setup>
import SlideBranch from './SlideBranch.vue';
import { computed, watchEffect } from 'vue';
import Icon from './AppIcon.vue';
import SchemaRefresh from './SchemaRefresh.vue';
import SchemaObjects from './SchemaObjects.vue';
import { buildObjectTree, mergeCatalogs } from '../explorer';
import { t, locale, messageText } from '../preferences';

const props = defineProps({
  states: Array,
  manual: Boolean,
  excluded: Map,
  databaseType: String,
  explorerTypes: Object,
  separatePackages: Boolean,
  search: String,
  selection: Object,
  blocked: Function,
});
const emit = defineEmits(['select', 'error']);
const open = computed(() => props.states.some((s) => s.otherSchemas.open));
const loading = computed(() =>
  props.states.some((s) => s.otherSchemas.loading),
);
const errors = computed(() => props.states.filter((s) => s.otherSchemas.error));
const schemas = computed(() => {
  const sources = new Map();
  for (const state of props.states) {
    for (const name of state.otherSchemas.schemas ?? []) {
      if (props.excluded.has(name)) continue;
      if (!sources.has(name)) sources.set(name, []);
      sources.get(name).push(state);
    }
  }
  return [...sources].sort(([a], [b]) => a.localeCompare(b, locale.value));
});

async function load(state, target, path, apply) {
  const cache = state.otherSchemas;
  const session = state.sessionId;
  const current = () =>
    state.otherSchemas === cache && state.sessionId === session;
  target.loading = true;
  try {
    const data = await state.request(path);
    if (current()) apply(data);
  } catch (error) {
    if (!current()) return;
    target.error = error.message;
    if (error.status === 410) emit('error', error, session);
  } finally {
    target.loading = false;
  }
}
function toggleOther() {
  const next = !open.value;
  for (const { otherSchemas: cache } of props.states) {
    cache.open = next;
    if (next) cache.error = '';
  }
}
function setExpanded(cache, name, open) {
  const entry = (cache.entries[name] ??= {
    schema: name,
    objects: null,
    loading: false,
    closedGroups: new Set(),
  });
  entry.open = open;
  entry.error = '';
}
function toggleSchema(name, states, next) {
  for (const state of states) setExpanded(state.otherSchemas, name, next);
}
function refresh(name, states) {
  for (const state of states) {
    const cache = state.otherSchemas;
    setExpanded(cache, name, !!cache.entries[name]?.open);
    loadObjects(state, name, state.otherSchemas.entries[name]);
  }
}
function loadObjects(state, name, entry) {
  const path = `objects?schema=${encodeURIComponent(name)}`;
  load(state, entry, path, (objects) => {
    entry.objects = objects;
    entry.loaded = true;
    entry.emptyGroups = null;
    if (props.databaseType !== 'oracle' || entry.initialized) return;
    entry.initialized = true;
    for (const schema of buildObjectTree(objects, { databaseType: 'oracle' }))
      for (const group of schema.groups)
        entry.closedGroups.add(`${name}:${group.type}`);
  });
}

// Never run two metadata requests on the same connection.
watchEffect(() => {
  if (!open.value) return;
  for (const state of props.states) {
    const cache = state.otherSchemas;
    cache.open = true;
    if (props.blocked(state)) continue;
    if (!cache.schemas && !cache.error) {
      load(state, cache, 'schemas', (names) => {
        cache.schemas = names;
        // A new connection can join an already expanded schema.
        for (const { otherSchemas } of props.states) {
          for (const [name, entry] of Object.entries(otherSchemas.entries)) {
            if (entry.open && names.includes(name))
              setExpanded(cache, name, true);
          }
        }
      });
      continue;
    }
    for (const [name, entry] of Object.entries(cache.entries)) {
      if (props.excluded.has(name)) continue;
      if (
        !props.manual &&
        entry.open &&
        (!entry.loaded || !entry.objects) &&
        !entry.error
      ) {
        loadObjects(state, name, entry);
        break;
      }
    }
  }
});

function schemaBranch(name, states) {
  const entries = states
    .map((s) => s.otherSchemas.entries[name])
    .filter((entry) => entry?.open);
  const catalog = mergeCatalogs(
    states,
    (s) => s.otherSchemas.entries[name],
    props.manual && props.databaseType,
  );
  const count = catalog.objects.length;
  if (!entries.length) return { count, open: false };
  const tree = buildObjectTree(catalog.objects, {
    emptyGroups: catalog.emptyGroups,
    databaseType: props.databaseType,
    separatePackages: props.separatePackages,
    explorerTypes: props.explorerTypes,
    search: props.search,
    locale: locale.value,
  });
  const pending = entries.some(
    (e) => e.loading || (!props.manual && !e.objects && !e.error),
  );
  const failures = entries.filter((e) => e.error);
  return {
    tree,
    count,
    open: true,
    loading: pending,
    errors: failures,
    empty: !tree.length && !pending && !failures.length,
    closedGroups: entries[0].closedGroups,
    sources: catalog.sources,
  };
}
const branches = computed(() =>
  schemas.value.map(([name, accounts]) => ({
    name,
    accounts,
    branch: schemaBranch(name, accounts),
  })),
);
</script>
<template>
  <div class="other-schemas">
    <button
      class="schema-heading"
      :aria-expanded="open"
      :disabled="states.every(blocked)"
      @click="toggleOther"
    >
      <Icon
        :name="open ? 'ChevronDown' : 'ChevronRight'"
        :size="13"
      />
      <Icon
        name="FolderOpen"
        :size="14"
      />
      <strong>{{ t('explorer.otherSchemas') }}</strong>
    </button>
    <SlideBranch
      :open="open"
      class="other-schema-list"
    >
      <p
        v-if="loading"
        class="schema-message"
        role="status"
      >
        {{ t('explorer.loadingSchemas') }}
      </p>
      <p
        v-for="state in errors"
        :key="state.sessionId"
        class="schema-message error-text"
        role="alert"
      >
        {{ messageText(state.otherSchemas.error) }}
      </p>
      <p
        v-if="!loading && !errors.length && !schemas.length"
        class="schema-message"
      >
        {{ t('explorer.noOtherSchemas') }}
      </p>
      <div
        v-for="{ name, accounts, branch } in branches"
        :key="name"
        class="schema-group"
      >
        <div class="schema-row">
          <button
            class="schema-heading"
            :aria-expanded="branch.open"
            :disabled="accounts.every(blocked)"
            @click="toggleSchema(name, accounts, !branch.open)"
          >
            <Icon
              :name="branch.open ? 'ChevronDown' : 'ChevronRight'"
              :size="13"
            />
            <Icon
              name="Database"
              :size="14"
            />
            <strong>{{ name }}</strong>
            <small aria-hidden="true">{{ branch.count }}</small>
          </button>
          <SchemaRefresh
            :name="name"
            :busy="accounts.some(blocked)"
            :loading="
              accounts.some((s) => s.otherSchemas.entries[name]?.loading)
            "
            @refresh="refresh(name, accounts)"
          />
        </div>
        <SlideBranch :open="branch.open">
          <p
            v-if="branch.loading"
            class="schema-message"
            role="status"
          >
            {{ t('explorer.loading') }}
          </p>
          <p
            v-for="(entry, index) in branch.errors"
            :key="index"
            class="schema-message error-text"
            role="alert"
          >
            {{ messageText(entry.error) }}
          </p>
          <SchemaObjects
            :manual="manual"
            v-for="schema in branch.tree"
            :key="schema.name"
            :schema="schema"
            :accounts="accounts"
            other
            :sources="branch.sources"
            :closed-groups="branch.closedGroups"
            :selection="selection"
            :separate-packages="separatePackages"
            :blocked="blocked"
            @error="(error, session) => emit('error', error, session)"
            @select="(object, state) => emit('select', object, state)"
          />
          <p
            v-if="branch.empty"
            class="schema-message"
          >
            {{ search ? t('explorer.noMatches') : t('explorer.noObjects') }}
          </p>
        </SlideBranch>
      </div>
    </SlideBranch>
  </div>
</template>
