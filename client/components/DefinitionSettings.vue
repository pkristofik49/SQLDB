<script setup>
import { ref, computed, watch } from 'vue';
import { t } from '../preferences';
import { isOracleOption } from '../definition-settings';
import OracleTransforms from '../oracle/components/OracleTransforms.vue';
import {
  oracleCatalog,
  disabledTransform,
  legacyTransforms,
  validateTransforms,
} from '../../shared/oracle/transforms';
import {
  defaultDefinitionOptions,
  definitionCapabilities,
} from '../../shared/definition-options';
const props = defineProps({
  modelValue: Object,
  catalog: Object,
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
const catalog = computed(() =>
  props.databaseType === 'oracle'
    ? (props.catalog ?? oracleCatalog(props.objectType))
    : null,
);
const draft = ref({});
const supportsEditionClause = computed(
  () =>
    catalog.value &&
    [
      'VIEW',
      'FUNCTION',
      'PROCEDURE',
      'PACKAGE',
      'PACKAGE BODY',
      'TRIGGER',
      'TYPE',
      'TYPE BODY',
      'SYNONYM',
      'LIBRARY',
      'SQL TRANSLATION PROFILE',
    ].includes(props.objectType),
);
const values = ref({});
const keys = computed(() => {
  const keys = definitionCapabilities(props.databaseType, props.objectType);
  return catalog.value
    ? keys.filter((key) => key !== 'transforms' && isOracleOption(key))
    : keys;
});
function reset(model) {
  draft.value = { ...defaultDefinitionOptions, ...model };
  if (!catalog.value) return;
  const saved =
    model?.transforms ??
    (model ? legacyTransforms(props.objectType, draft.value) : {});
  values.value = Object.fromEntries(
    catalog.value.fields.map(({ name, value }) => [name, saved[name] ?? value]),
  );
}
const overrides = computed(() => {
  const result = {};
  for (const field of catalog.value?.fields ?? []) {
    const value = values.value[field.name];
    if (
      value != null &&
      value !== '' &&
      value !== field.value &&
      !disabledTransform(field.name, values.value)
    )
      result[field.name] = value;
  }
  return result;
});
const valid = computed(
  () =>
    !catalog.value || validateTransforms(catalog.value.fields, overrides.value),
);
function apply() {
  if (props.disabled || !valid.value) return;
  const options = { ...draft.value };
  if (catalog.value) options.transforms = overrides.value;
  emit('apply', options);
}
watch(
  () => [props.modelValue, props.databaseType, props.objectType, catalog.value],
  () => reset(props.modelValue),
  { immediate: true },
);
</script>
<template>
  <details
    v-if="keys.length || catalog"
    class="definition-settings"
  >
    <summary>{{ t('definition.settings') }}</summary>
    <form @submit.prevent="apply">
      <fieldset
        v-if="keys.length"
        :disabled="disabled"
      >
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
      <fieldset
        v-if="supportsEditionClause"
        :disabled="disabled"
      >
        <legend>{{ t('definition.output') }}</legend>
        <label>
          <input
            v-model="draft.omitEditionClause"
            type="checkbox"
          />
          <span>{{ t('definition.omitEditionClause') }}</span>
        </label>
        <label v-if="objectType === 'TRIGGER'">
          <input
            v-model="draft.omitTriggerEnable"
            type="checkbox"
          />
          <span>{{ t('definition.omitTriggerEnable') }}</span>
        </label>
      </fieldset>
      <OracleTransforms
        v-if="catalog"
        v-model="values"
        :catalog="catalog"
        :disabled="disabled"
      />
      <p
        v-if="!valid"
        role="alert"
      >
        {{ t('definition.invalidTransforms') }}
      </p>
      <div class="definition-settings-actions">
        <button
          type="submit"
          class="button secondary compact"
          :disabled="disabled || !valid"
        >
          {{ t('definition.generate') }}
        </button>
        <button
          type="button"
          class="button subtle compact"
          :disabled="disabled"
          @click="reset(null)"
        >
          {{ t('definition.reset') }}
        </button>
      </div>
    </form>
  </details>
</template>
