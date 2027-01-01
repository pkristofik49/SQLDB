<script setup>
import { computed, ref, watch } from 'vue';
import {
  defaultGrid,
  dateFormats,
  gridFields,
  gridFlags,
  gridStyles,
  validGrid,
} from '../../shared/grid';
import { t } from '../preferences';
import Icon from './AppIcon.vue';
import FontStyleSelect from './FontStyleSelect.vue';
import { displayCell } from '../result-cell';

defineProps({ saving: Boolean });
const grid = defineModel({ type: Object });
const draft = ref({ ...defaultGrid, ...grid.value });
watch(
  draft,
  (value) => {
    grid.value = { ...value };
  },
  { deep: true, flush: 'sync' },
);
const valid = computed(() => validGrid(draft.value));
const sample = (value, type) =>
  displayCell(value, { type }, valid.value ? draft.value : defaultGrid);
const title = (key) => t(`grid.${key}`);
function restore() {
  draft.value = { ...defaultGrid };
  grid.value = null;
}
</script>
<template>
  <div class="grid-settings">
    <h3>{{ t('grid.title') }}</h3>
    <div
      class="grid-configured"
      :style="gridStyles(valid ? draft : defaultGrid)"
    >
      <div class="grid-sample table-scroll">
        <table
          class="result-table"
          :aria-label="t('display.preview')"
        >
          <thead>
            <tr>
              <th>ID</th>
              <th>PRODUCT</th>
              <th>PRICE</th>
              <th>DATE</th>
              <th>CLOB</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(name, i) in ['Notebook', 'Monitor', 'USB-C']"
              :key="name"
            >
              <td class="numeric-cell">{{ i + 1 }}</td>
              <td>{{ name }}</td>
              <td class="numeric-cell">
                {{ sample([1250, null, 19][i], 'NUMBER') }}
              </td>
              <td>{{ sample('2026-12-31 16:05:12', 'DATE') }}</td>
              <td>{{ sample(name + ' · SQLDB', 'CLOB') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <fieldset :disabled="saving">
      <label
        v-for="(field, key) in gridFields"
        :key="key"
      >
        {{ title(key) }}
        <input
          type="number"
          v-model.number="draft[key]"
          :disabled="key === 'lobLength' && !draft.showLob"
          :min="field.min"
          :max="field.max"
          :step="field.step ?? 1"
          required
        />
      </label>
      <label>
        {{ title('fontStyle') }}
        <FontStyleSelect v-model="draft.fontStyle" />
      </label>
      <label class="date-format">
        {{ title('dateFormat') }}
        <select v-model="draft.dateFormat">
          <option
            v-for="format in dateFormats"
            :key="format"
            :value="format"
          >
            {{ format === 'original' ? t('grid.original') : format }}
          </option>
        </select>
      </label>
      <label
        v-for="(_, key) in gridFlags"
        :key="key"
      >
        {{ title(key) }}
        <input
          type="checkbox"
          v-model="draft[key]"
        />
      </label>
    </fieldset>
    <p
      v-if="!valid"
      role="alert"
    >
      {{ t('grid.invalid') }}
    </p>
    <footer>
      <button
        class="button subtle"
        :disabled="saving"
        @click="restore"
      >
        <Icon
          name="Undo2"
          :size="15"
        />{{ t('display.reset') }}
      </button>
    </footer>
  </div>
</template>
<style scoped>
.grid-settings {
  padding: clamp(10px, 2vw, 22px);
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
h3 {
  margin: 0;
  font-size: 1.0625rem;
}
.grid-sample {
  border-radius: 7px;
  border: 1px solid var(--line);
  max-height: 26dvh;
}
fieldset {
  display: grid;
  min-width: 0;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  gap: 10px 24px;
  margin: 0;
  border: 0;
  padding: 0;
}
label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 0.8125rem;
  min-height: 30px;
}
input[type='number'] {
  padding: 6px 8px;
  width: 80px;
}
select {
  width: 142px;
  padding: 6px 8px;
}
.date-format select {
  font: 12px var(--mono);
  width: 190px;
  max-width: 67%;
}
input[type='checkbox'] {
  width: 16px;
  height: 16px;
  cursor: pointer;
}
input:invalid {
  border-color: var(--theme-ink-ec9b98);
}
p {
  color: var(--theme-ink-ec9b98);
  margin: 0;
}
footer {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  border-top: 1px solid var(--line);
  padding-top: 12px;
}
footer button:first-child {
  margin-right: auto;
}
@media (max-width: 600px) {
  .grid-settings {
    gap: 9px;
  }
  fieldset {
    gap: 4px;
  }
  footer .button {
    font-size: 0.75rem;
    padding: 5px 8px;
  }
  footer button:first-child {
    width: 100%;
    justify-content: flex-start;
  }
}
</style>
