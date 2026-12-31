<script setup>
import SlideBranch from './SlideBranch.vue';
import { computed, ref } from 'vue';
import Icon from './AppIcon.vue';
import { objectKinds, replaceObjectGroup } from '../explorer';
import { t, messageText } from '../preferences';
const props = defineProps({
  schema: Object,
  accounts: Array,
  other: Boolean,
  closedGroups: Set,
  selection: Object,
  sources: Map,
  blocked: Function,
});
const emit = defineEmits(['select', 'error']);
function open(object) {
  const state = props.sources.get(object);
  if (props.blocked(state)) return;
  props.selection.reset(object);
  emit('select', object, state);
}
function statusText({ status, activation }) {
  return [status, activation].filter(Boolean).join(' · ');
}
function statusClass(status) {
  if (['INVALID', 'UNUSABLE'].includes(status)) return 'error-text';
  if (['DISABLED', 'NOT POPULATED'].includes(status)) return 'warning';
  if (['VALID', 'ENABLED', 'POPULATED'].includes(status)) return 'success';
}
const icon = (type) => objectKinds[type]?.icon || 'FileCode2';
const label = (type) =>
  objectKinds[type] ? t(objectKinds[type].labelKey) : type;
const refreshLabel = (type) =>
  t('explorer.refreshGroup', { group: label(type), schema: props.schema.name });
const errors = ref(new Map());
const busy = computed(() => props.accounts.some(props.blocked));
const refreshing = (type) =>
  props.accounts.some(
    (state) => state.refreshingGroup === `${props.schema.name}\0${type}`,
  );
async function refresh(type) {
  if (busy.value) return;
  const schema = props.schema.name;
  const query = new URLSearchParams({ schema, type });
  errors.value.delete(type);
  await Promise.all(
    props.accounts.map(async (state) => {
      const session = state.sessionId;
      const target = props.other ? state.otherSchemas.entries[schema] : state;
      if (!session || !target) return;
      state.refreshingGroup = `${schema}\0${type}`;
      try {
        const rows = await state.request(`objects?${query}`);
        if (state.sessionId === session)
          replaceObjectGroup(target, schema, type, rows);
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
        :aria-expanded="!closedGroups.has(`${schema.name}:${group.type}`)"
        @click="toggleGroup(`${schema.name}:${group.type}`)"
      >
        <Icon
          :name="
            closedGroups.has(`${schema.name}:${group.type}`)
              ? 'ChevronRight'
              : 'ChevronDown'
          "
          :size="12"
        /><Icon
          :name="icon(group.type)"
          :size="14"
        />
        <span>{{ label(group.type) }}</span>
        <small>{{ group.items.length }}</small>
      </button>
      <button
        class="icon-button group-refresh"
        :aria-label="refreshLabel(group.type)"
        :title="refreshLabel(group.type)"
        :disabled="busy"
        @click="refresh(group.type)"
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
      :open="!closedGroups.has(`${schema.name}:${group.type}`)"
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
          :title="`${object.schema}.${object.name}`"
          :aria-label="object.name"
          :data-object-key="selection.key(object)"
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
          <Icon
            :name="icon(object.type)"
            :size="13"
          />
          <span>{{ object.name }}</span>
          <small
            v-if="object.status || object.activation"
            class="object-status"
          >
            <span
              v-if="object.status"
              :class="statusClass(object.status)"
            >
              {{ object.status }}
            </span>
            <span
              v-if="object.activation"
              :class="statusClass(object.activation)"
            >
              {{ object.activation }}
            </span>
          </small>
        </button>
        <button
          class="object-arrow"
          :aria-label="t('explorer.openObject', { name: object.name })"
          :title="t('explorer.openObject', { name: object.name })"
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
