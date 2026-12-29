<script setup>
import { ref, computed, watch } from 'vue';
import { t } from '../preferences';
import {
  defaultDefinitionOptions,
  definitionCapabilities,
} from '../../shared/definition-options';
const props = defineProps({
  modelValue: Object,
  databaseType: String,
  objectType: String,
  disabled: Boolean,
});
const emit = defineEmits(['apply']);
const labels = {
  includeSchema: 'definition.includeSchema',
  includeIndexes: 'definition.includeIndexes',
  includeComments: 'definition.includeComments',
  includeConstraints: 'definition.includeConstraints',
  includeStorage: 'definition.includeStorage',
};
const draft = ref({ ...defaultDefinitionOptions, ...props.modelValue });
const keys = computed(() =>
  definitionCapabilities(props.databaseType, props.objectType),
);
watch(
  () => [props.modelValue, props.databaseType, props.objectType],
  () => {
    draft.value = { ...defaultDefinitionOptions, ...props.modelValue };
  },
);
</script>
<template>
  <details
    v-if="keys.length"
    class="definition-settings"
  >
    <summary>{{ t('definition.settings') }}</summary>
    <form @submit.prevent="emit('apply', { ...draft })">
      <fieldset :disabled="disabled">
        <legend>{{ t('definition.include') }}</legend>
        <label
          v-for="key in keys"
          :key="key"
        >
          <input
            v-model="draft[key]"
            type="checkbox"
          />
          <span>{{ t(labels[key]) }}</span>
        </label>
      </fieldset>
      <p v-if="objectType === 'TABLE'">{{ t('definition.indexHint') }}</p>
      <div class="definition-settings-actions">
        <button
          type="submit"
          class="button secondary compact"
          :disabled="disabled"
        >
          {{ t('definition.generate') }}
        </button>
        <button
          type="button"
          class="button subtle compact"
          :disabled="disabled"
          @click="draft = { ...defaultDefinitionOptions }"
        >
          {{ t('definition.reset') }}
        </button>
      </div>
    </form>
  </details>
</template>
