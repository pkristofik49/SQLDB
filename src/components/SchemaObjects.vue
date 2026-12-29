<script setup>
import Icon from './AppIcon.vue';
import { objectKinds } from '../explorer';
import { t } from '../preferences';
defineProps({
  schema: Object,
  closedGroups: Set,
  selected: Object,
  disabled: Boolean,
});
const emit = defineEmits(['toggle-group', 'select']);
const icon = (type) => objectKinds[type]?.icon || 'FileCode2';
</script>
<template>
  <div
    v-for="group in schema.groups"
    :key="group.type"
    class="object-group"
  >
    <button
      class="object-group-heading"
      :aria-expanded="!closedGroups.has(`${schema.name}:${group.type}`)"
      @click="emit('toggle-group', `${schema.name}:${group.type}`)"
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
      <span>{{
        objectKinds[group.type]
          ? t(objectKinds[group.type].labelKey)
          : group.type
      }}</span>
      <small>{{ group.items.length }}</small>
    </button>
    <div
      v-if="!closedGroups.has(`${schema.name}:${group.type}`)"
      class="object-items"
    >
      <button
        v-for="object in group.items"
        :key="object.name"
        :class="[
          'object-item',
          {
            selected:
              selected?.schema === object.schema &&
              selected?.name === object.name &&
              selected?.type === object.type,
          },
        ]"
        :title="`${object.schema}.${object.name}`"
        :disabled="disabled"
        @click="emit('select', object)"
      >
        <Icon
          :name="icon(object.type)"
          :size="13"
        />
        <span>{{ object.name }}</span>
        <Icon
          name="ChevronRight"
          :size="11"
          class="object-arrow"
        />
      </button>
    </div>
  </div>
</template>
