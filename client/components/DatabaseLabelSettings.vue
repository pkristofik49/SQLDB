<script setup>
import { computed, ref } from 'vue';
import { t } from '../preferences';
import {
  databaseLabel,
  defaultDatabaseLabel,
  labelKeywords,
  validDatabaseLabel,
} from '../../shared/database-label';

defineProps({ saving: Boolean });
const draft = defineModel({ type: String, default: defaultDatabaseLabel });
const input = ref(null);
const valid = computed(() => validDatabaseLabel(draft.value));

function insert(keyword) {
  const field = input.value;
  const selected = field.selectionEnd - field.selectionStart;
  if (draft.value.length - selected + keyword.length > 256) return;
  field.setRangeText(keyword, field.selectionStart, field.selectionEnd, 'end');
  draft.value = field.value;
  field.focus();
}
</script>
<template>
  <div class="label-settings">
    <label for="database-label">{{ t('labels.format') }}</label>
    <input
      id="database-label"
      ref="input"
      v-model="draft"
      :disabled="saving"
      :aria-invalid="!valid"
      maxlength="256"
      spellcheck="false"
      autocomplete="off"
    />
    <div class="keywords">
      <button
        v-for="word in labelKeywords"
        :key="word"
        type="button"
        :disabled="saving"
        @click="insert(word)"
      >
        {{ word }}
      </button>
    </div>
    <p
      v-if="!valid"
      role="alert"
    >
      {{ t('labels.invalid') }}
    </p>
    <div
      v-else
      class="sample"
    >
      {{ t('labels.preview') }}
      <output>{{ databaseLabel(draft, 'Orders', 'DEV', 'LOCAL') }}</output>
    </div>
    <div>
      <button
        class="button secondary"
        type="button"
        :disabled="saving || draft === defaultDatabaseLabel"
        @click="draft = defaultDatabaseLabel"
      >
        {{ t('settings.resetDirectory') }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.label-settings {
  display: grid;
  gap: 12px;
  font-size: 0.875rem;
  grid-template-columns: minmax(0, 1fr);
}
input {
  min-width: 0;
  padding: 10px;
  font: 0.8125rem var(--mono);
}
div {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.keywords button {
  border: 1px solid var(--line);
  color: var(--green);
  padding: 6px 9px;
  border-radius: 6px;
  font: 0.75rem var(--mono);
}
.keywords button:hover,
.sample {
  background: var(--panel);
}
.sample {
  flex-direction: column;
  padding: 16px;
  border-radius: 6px;
  color: var(--muted);
}
output {
  color: var(--green);
  font-weight: 600;
  overflow-wrap: anywhere;
}
</style>
