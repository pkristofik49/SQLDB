<script setup>
import SlideBranch from './SlideBranch.vue';
import { computed, watch } from 'vue';
import { createExplorerSelection } from '../explorer-selection';
import Icon from './AppIcon.vue';
import SchemaObjects from './SchemaObjects.vue';
import OtherSchemas from './OtherSchemas.vue';
import { buildObjectTree, mergeCatalogs } from '../explorer';
import { t, locale, messageText } from '../preferences';

const props = defineProps({
  states: Array,
  databaseType: String,
  separatePackages: Boolean,
  search: String,
  selected: Object,
  blocked: Function,
});
const emit = defineEmits(['select', 'retry', 'error']);
const selection = createExplorerSelection();
watch(
  () => [props.selected, props.separatePackages],
  () => {
    const item = props.selected;
    selection.reset(
      !props.separatePackages && item?.type === 'PACKAGE BODY'
        ? { ...item, type: 'PACKAGE' }
        : item,
    );
  },
  { immediate: true },
);
const errors = computed(() => props.states.filter((s) => s.catalogError));
const loading = computed(() =>
  props.states.some((s) => !s.loaded && !s.catalogError),
);
const catalog = computed(() =>
  mergeCatalogs(props.states.filter((s) => s.loaded && !s.catalogError)),
);
const tree = computed(() =>
  buildObjectTree(catalog.value.objects, {
    emptyGroups: catalog.value.emptyGroups,
    databaseType: props.databaseType,
    separatePackages: props.separatePackages,
    search: props.search,
    locale: locale.value,
  }).map((schema) => ({
    ...schema,
    accounts: catalog.value.schemas.get(schema.name),
  })),
);
function expanded({ name, accounts }) {
  return accounts[0].schemaExpansion.get(name) ?? tree.value.length === 1;
}
function toggleSchema(schema) {
  schema.accounts[0].schemaExpansion.set(schema.name, !expanded(schema));
}
</script>

<template>
  <div
    v-for="state in errors"
    :key="state.sessionId"
    class="schema-message error-text"
    role="alert"
  >
    {{ state.profile.name }} · {{ messageText(state.catalogError) }}
    <button
      class="button subtle compact"
      :disabled="blocked(state)"
      @click="emit('retry', state.profile.id)"
    >
      {{ t('common.retry') }}
    </button>
  </div>
  <p
    v-if="loading"
    class="schema-message"
    role="status"
  >
    {{ t('explorer.loading') }}
  </p>
  <div
    v-for="schema in tree"
    :key="schema.name"
    class="schema-group"
  >
    <button
      class="schema-heading"
      :aria-expanded="expanded(schema)"
      @click="toggleSchema(schema)"
    >
      <Icon
        :name="expanded(schema) ? 'ChevronDown' : 'ChevronRight'"
        :size="13"
      />
      <Icon
        name="Database"
        :size="14"
      />
      <strong>{{ schema.name }}</strong>
      <span>{{ t('explorer.schema') }}</span>
    </button>
    <SlideBranch :open="expanded(schema)">
      <SchemaObjects
        :schema="schema"
        :separate-packages="separatePackages"
        :closed-groups="schema.accounts[0].closedGroups"
        :accounts="schema.accounts"
        :sources="catalog.sources"
        :selection="selection"
        :blocked="blocked"
        @error="(error, session) => emit('error', error, session)"
        @select="(object, state) => emit('select', object, state)"
      />
    </SlideBranch>
  </div>
  <p
    v-if="!tree.length && !loading && !errors.length"
    class="schema-message"
  >
    {{ search ? t('explorer.noMatches') : t('explorer.noObjects') }}
  </p>
  <OtherSchemas
    v-if="databaseType !== 'sqlite' && !loading"
    :states="states"
    :excluded="catalog.schemas"
    :database-type="databaseType"
    :separate-packages="separatePackages"
    :search="search"
    :selection="selection"
    :blocked="blocked"
    @select="(object, state) => emit('select', object, state)"
    @error="(error, session) => emit('error', error, session)"
  />
</template>
