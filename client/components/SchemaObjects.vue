<script setup>
import SlideBranch from './SlideBranch.vue';
import { computed, ref } from 'vue';
import Icon from './AppIcon.vue';
import { objectKinds, replaceObjectGroup } from '../explorer';
import { t, messageText } from '../preferences';
const props = defineProps({
  schema: Object,
  separatePackages: Boolean,
  accounts: Array,
  other: Boolean,
  manual: Boolean,
  closedGroups: Set,
  selection: Object,
  sources: Map,
  blocked: Function,
});
const emit = defineEmits(['select', 'error']);
const invalid = (group, item) =>
  item.status === 'INVALID' || group.pairs?.get(item)?.status === 'INVALID';
function open(object) {
  const state = props.sources.get(object);
  if (props.blocked(state)) return;
  props.selection.reset(object);
  emit('select', object, state);
}
function statusText({ status, activation }) {
  return [status, activation].filter(Boolean).join(' · ');
}
const icon = (type) => objectKinds[type]?.icon || 'FileCode2';
const displayName = (item) => item.label ?? item.name;
const objectTitle = (item) =>
  [`${item.schema}.${item.name}`, item.label, item.hint]
    .filter(Boolean)
    .join(' · ');
const label = (type) =>
  objectKinds[type] ? t(objectKinds[type].labelKey) : type;
const refreshLabel = (type) =>
  t('explorer.refreshGroup', { group: label(type), schema: props.schema.name });
const errors = ref(new Map());
const busy = computed(() => props.accounts.some(props.blocked));
function known(group) {
  if (!props.manual || group.items.length) return true;
  const name = props.schema.name;
  return props.accounts.every((state) => {
    const target = props.other ? state.otherSchemas.entries[name] : state;
    return target?.loaded || target?.emptyGroups?.has(name + '\0' + group.type);
  });
}
function expanded(group) {
  return (
    known(group) &&
    !props.closedGroups.has(props.schema.name + ':' + group.type)
  );
}
const refreshing = (type) =>
  props.accounts.some(
    (state) => state.refreshingGroup === `${props.schema.name}\0${type}`,
  );
async function refresh(group) {
  if (busy.value) return;
  const { type } = group;
  const uninitialized = !known(group);
  const schema = props.schema.name;
  const types =
    !props.separatePackages && type === 'PACKAGE'
      ? ['PACKAGE', 'PACKAGE BODY']
      : [type];
  errors.value.delete(type);
  await Promise.all(
    props.accounts.map(async (state) => {
      const session = state.sessionId;
      const target = props.other ? state.otherSchemas.entries[schema] : state;
      if (!session || !target) return;
      state.refreshingGroup = `${schema}\0${type}`;
      try {
        const results = [];
        for (const kind of types) {
          const query = new URLSearchParams({ schema, type: kind });
          results.push(await state.request(`objects?${query}`));
          if (state.sessionId !== session) return;
        }
        if (uninitialized) props.closedGroups.add(schema + ':' + type);
        types.forEach((kind, i) =>
          replaceObjectGroup(target, schema, kind, results[i]),
        );
      } catch (error) {
        if (state.sessionId !== session) return;
        if (error.status === 410) emit('error', error, session);
        else errors.value.set(type, error.message);
      } finally {
        state.refreshingGroup = null;
      }
    }),
  );
}
function toggleGroup(key) {
  const groups = props.closedGroups;
  if (groups.has(key)) groups.delete(key);
  else groups.add(key);
}
</script>
<template>
  <div
    v-for="group in schema.groups"
    :key="group.type"
    class="object-group"
  >
    <div class="object-group-row">
      <button
        class="object-group-heading"
        :aria-expanded="expanded(group)"
        :disabled="!known(group)"
        @click="toggleGroup(`${schema.name}:${group.type}`)"
      >
        <Icon
          :name="expanded(group) ? 'ChevronDown' : 'ChevronRight'"
          :size="12"
        /><Icon
          :name="icon(group.type)"
          :size="14"
        />
        <span>{{ label(group.type) }}</span>
        <small v-if="known(group)">{{ group.items.length }}</small>
      </button>
      <button
        class="icon-button group-refresh"
        :aria-label="refreshLabel(group.type)"
        :title="refreshLabel(group.type)"
        :disabled="busy"
        @click="refresh(group)"
      >
        <Icon
          name="RefreshCw"
          :size="13"
          :class="{ spinning: refreshing(group.type) }"
        />
      </button>
    </div>
    <p
      v-if="errors.has(group.type)"
      class="schema-message error-text"
      role="alert"
    >
      {{ messageText(errors.get(group.type)) }}
    </p>
    <SlideBranch
      :open="expanded(group)"
      class="object-items"
    >
      <div
        v-for="object in group.items"
        :key="object.name"
        class="object-item"
        :class="{ selected: selection.has(object) }"
      >
        <button
          class="object-name"
          :title="objectTitle(object)"
          :aria-label="displayName(object)"
          :data-object-key="selection.key(object)"
          :data-account="sources.get(object).profile.id"
          :aria-pressed="selection.has(object)"
          :aria-description="statusText(object) || undefined"
          :disabled="blocked(sources.get(object))"
          @click="
            $event.detail === 0 ? open(object) : selection.pick($event, object)
          "
          @dblclick.exact="open(object)"
          @keydown.esc="selection.reset()"
          @keydown.right.prevent="open(object)"
        >
          <span
            class="object-icon"
            :class="{ invalid: invalid(group, object) }"
          >
            <Icon
              :name="icon(object.type)"
              :size="13"
            />
            <Icon
              v-if="invalid(group, object)"
              class="object-cross"
              name="X"
              :size="21"
            />
          </span>
          <span class="object-label">{{ displayName(object) }}</span>
        </button>
        <button
          v-if="group.pairs?.has(object)"
          class="icon-button"
          :title="t('explorer.body', { name: object.name })"
          :aria-label="t('explorer.body', { name: object.name })"
          :disabled="blocked(sources.get(group.pairs.get(object)))"
          @click="open(group.pairs.get(object))"
        >
          <Icon
            name="Code2"
            :size="14"
          />
        </button>
        <button
          class="object-arrow"
          :aria-label="t('explorer.openObject', { name: displayName(object) })"
          :title="t('explorer.openObject', { name: displayName(object) })"
          :disabled="blocked(sources.get(object))"
          @click="open(object)"
        >
          <Icon
            name="ChevronRight"
            :size="15"
          />
        </button>
      </div>
    </SlideBranch>
  </div>
</template>
