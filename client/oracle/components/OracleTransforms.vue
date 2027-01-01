<script setup>
import { t } from '../../preferences';
import { choices, disabledTransform } from '../../../shared/oracle/transforms';
defineProps({ catalog: { type: Object, required: true }, disabled: Boolean });
const values = defineModel({ type: Object, required: true });
function label(field) {
  const key = 'definition.' + field.name;
  const text = t(key);
  return text === key ? field.description : text;
}
</script>
<template>
  <fieldset
    class="oracle-transforms"
    :disabled="disabled"
  >
    <legend>{{ t('definition.transforms') }}</legend>
    <p v-if="catalog.fallback">{{ t('definition.fallback') }}</p>
    <label
      v-for="field in catalog.fields"
      :key="field.name"
      :title="field.description"
    >
      <span>
        <code>{{ field.name }}</code>
        {{ label(field) }}
      </span>
      <input
        v-if="field.kind === 'BOOLEAN' && field.value != null"
        v-model="values[field.name]"
        type="checkbox"
        :disabled="disabledTransform(field.name, values)"
      />
      <select
        v-else-if="choices[field.name] || field.kind === 'BOOLEAN'"
        v-model="values[field.name]"
        :disabled="disabledTransform(field.name, values)"
      >
        <option :value="null">{{ t('definition.default') }}</option>
        <template v-if="field.kind === 'BOOLEAN'">
          <option :value="true">{{ t('common.yes') }}</option>
          <option :value="false">{{ t('common.no') }}</option>
        </template>
        <template v-else>
          <option
            v-for="value in choices[field.name]"
            :key="value"
          >
            {{ value }}
          </option>
        </template>
      </select>
      <input
        v-else
        v-model="values[field.name]"
        :type="field.kind === 'NUMBER' ? 'number' : 'text'"
        step="any"
        maxlength="2000"
        :placeholder="t('definition.default')"
        :disabled="disabledTransform(field.name, values)"
      />
    </label>
  </fieldset>
</template>
