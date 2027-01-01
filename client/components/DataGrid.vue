<script setup>
import { requestText } from '../dialog';
import { t, locale, messageText } from '../preferences';
import { ref, computed, watch, nextTick } from 'vue';
import Icon from './AppIcon.vue';
import { displayCell, isLob } from '../result-cell';
import { inferTable, targetName, sqlExport } from '../sql-export';
import LobDialog from './LobDialog.vue';
import { createExport, exportFormats } from '../exports';
import { selectResultRows } from '../result-rows';
const props = defineProps({
  result: Object,
  grid: Object,
  loading: Boolean,
  loadAll: Function,
  exportBlocked: Boolean,
});
const search = ref(''),
  page = ref(1),
  pageSize = ref(50),
  sortIndex = ref(-1),
  direction = ref(1);
const exportFormat = ref('csv'),
  exporting = ref(false),
  exportError = ref(null);
const lob = ref(null);
const copied = ref(false);
const mergeKeys = ref(null);
const blocked = computed(
  () =>
    exporting.value ||
    props.loading ||
    props.exportBlocked ||
    (exportFormat.value === 'merge' && !mergeKeys.value),
);
const source = computed(() =>
  inferTable(props.result?.log?.sql ?? '', props.result?.databaseType),
);
const text = (value, index) =>
  displayCell(value, props.result.columns[index], props.grid ?? {});
function showCell(value, index) {
  const column = props.result.columns[index];
  if (isLob(value, column)) lob.value = { name: column.name, value };
}
function formatLabel(format) {
  if (format === 'insert' || format === 'merge') return t(`export.${format}`);
  return format === 'xlsx' ? 'Excel (.xlsx)' : format.toUpperCase();
}
watch(exportFormat, async (format, _, cleanup) => {
  exportError.value = null;
  copied.value = false;
  const table = source.value,
    result = props.result;
  if (format !== 'merge' || !table || mergeKeys.value) return;
  let current = true;
  cleanup(() => (current = false));
  try {
    const keys = await props.loadAll(result, {
      schema: table.schema,
      name: table.name,
    });
    if (!current || props.result !== result) return;
    // Validate the full key before fetching a potentially large result set.
    sqlExport('merge', result.columns, [], {
      table,
      engine: result.databaseType,
      keys,
    });
    mergeKeys.value = keys;
  } catch (error) {
    if (current && props.result === result) exportError.value = error;
  }
});
function selection() {
  const columns = props.result?.columns,
    grid = props.grid ?? {};
  return {
    display: (value, index) => displayCell(value, columns[index], grid),
    search: search.value,
    sortIndex: sortIndex.value,
    direction: direction.value,
    locale: locale.value,
  };
}
const filtered = computed(() =>
  selectResultRows(props.result?.rows || [], selection()),
);
const pages = computed(() =>
  Math.max(1, Math.ceil(filtered.value.length / pageSize.value)),
);
const visible = computed(() =>
  filtered.value.slice(
    (page.value - 1) * pageSize.value,
    page.value * pageSize.value,
  ),
);
watch([search, pageSize, () => props.result], () => {
  page.value = 1;
});
watch(
  () => props.result,
  () => {
    sortIndex.value = -1;
    lob.value = null;
    copied.value = false;
    mergeKeys.value = null;
    if (exportFormat.value === 'merge') exportFormat.value = 'csv';
    search.value = '';
    exportError.value = null;
  },
);
function sort(index) {
  if (sortIndex.value === index) direction.value *= -1;
  else {
    sortIndex.value = index;
    direction.value = 1;
  }
}
async function exportData(copy = false) {
  if (blocked.value || !props.result?.columns.length) return;
  const original = props.result,
    options = selection(),
    format = exportFormat.value,
    sheetName = t('results.title');
  exporting.value = true;
  exportError.value = null;
  copied.value = false;
  try {
    const engine = original.databaseType;
    let table = source.value;
    const keys = mergeKeys.value;
    if (!table && format === 'insert') {
      const input = await requestText(
        t('export.target'),
        copy ? 'common.copy' : 'export.download',
        (text) => (targetName(text, engine) ? '' : t('export.targetRequired')),
      );
      if (input === null) return;
      table = targetName(input, engine);
    }
    await nextTick();
    const result = original.truncated
      ? await props.loadAll?.(original)
      : original;
    if (!result || result.truncated)
      throw Object.assign(new Error(), {
        translationKey: 'export.incomplete',
      });
    if (
      result.columns.length !== original.columns.length ||
      result.columns.some(
        (column, index) => column.name !== original.columns[index].name,
      )
    )
      throw Object.assign(new Error(), {
        translationKey: 'export.resultChanged',
      });
    const rows = selectResultRows(result.rows, options);
    const file = await createExport(format, result.columns, rows, {
      sheetName,
      table,
      engine,
      keys,
    });
    if (copy) {
      try {
        await navigator.clipboard.writeText(file.data);
        copied.value = true;
        setTimeout(() => (copied.value = false), 2500);
      } catch {
        throw { translationKey: 'export.copyFailed' };
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([file.data], { type: file.type }));
    const link = document.createElement('a');
    link.href = url;
    const date = new Date().toISOString().slice(0, 10);
    link.download = `sqldb-results-${date}.${file.extension ?? format}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    exportError.value = error;
  } finally {
    exporting.value = false;
  }
}
</script>
<template>
  <div class="data-grid">
    <div
      v-if="result?.columns?.length"
      class="grid-toolbar"
    >
      <div class="result-info">
        <span class="live-dot"></span
        ><strong>{{ result.rows.length.toLocaleString(locale) }}</strong>
        {{ t('common.rows') }}<span class="toolbar-divider"></span
        ><Icon
          name="Clock3"
          :size="13"
        />{{ result.duration }} ms<span
          v-if="result.truncated"
          class="limit-badge"
          >{{ t('results.limitReached') }}</span
        >
      </div>
      <div class="grid-actions">
        <label class="table-search"
          ><Icon
            name="Search"
            :size="14"
          /><input
            v-model="search"
            :placeholder="t('results.filterPlaceholder')"
            :aria-label="t('results.filter')"
          /><kbd>/</kbd></label
        ><select
          v-model="exportFormat"
          class="export-format"
          :aria-label="t('export.format')"
          :disabled="exporting"
        >
          <option
            v-for="format in exportFormats"
            :key="format"
            :value="format"
            :disabled="format === 'merge' && !source"
            :title="format === 'merge' ? t('export.noKey') : ''"
          >
            {{ formatLabel(format) }}
          </option></select
        ><button
          class="button subtle compact"
          :disabled="blocked"
          :title="result.truncated ? t('export.allRowsHint') : ''"
          @click="exportData()"
        >
          <Icon
            :name="exporting ? 'LoaderCircle' : 'ArrowDownToLine'"
            :class="{ spinning: exporting }"
            :size="14"
          />{{ t(exporting ? 'export.preparing' : 'export.download') }}
        </button>
        <button
          class="button subtle compact copy-export"
          :disabled="blocked || exportFormat === 'xlsx'"
          :title="t(copied ? 'export.copied' : 'export.copy')"
          :aria-label="t(copied ? 'export.copied' : 'export.copy')"
          @click="exportData(true)"
        >
          <Icon
            :name="copied ? 'Check' : 'Copy'"
            :size="15"
          />
        </button>
      </div>
    </div>
    <div
      v-if="exportError"
      class="export-error"
      role="alert"
    >
      <Icon
        name="CircleAlert"
        :size="14"
      /><span>{{
        exportError.translationKey
          ? t(exportError.translationKey, exportError.params)
          : t('export.failed') + ' ' + messageText(exportError.message)
      }}</span
      ><button
        class="icon-button"
        :aria-label="t('status.closeError')"
        @click="exportError = null"
      >
        <Icon
          name="X"
          :size="13"
        />
      </button>
    </div>
    <div
      v-if="result?.columns?.length"
      class="table-scroll"
      :aria-busy="loading"
    >
      <table class="result-table">
        <thead>
          <tr>
            <th class="row-index">#</th>
            <th
              v-for="(column, index) in result.columns"
              :key="index"
              :aria-sort="
                sortIndex === index
                  ? direction === 1
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              "
            >
              <button @click="sort(index)">
                <span class="column-type">{{
                  /int|number|real|numeric|decimal|^2[013]$|^1700$/i.test(
                    column.type,
                  )
                    ? '#'
                    : 'Aa'
                }}</span>{{ column.name
                }}<Icon
                  name="ArrowUpDown"
                  :size="12"
                  :class="{ sorted: sortIndex === index }"
                />
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, rowIndex) in visible"
            :key="rowIndex"
          >
            <td class="row-index">
              {{ (page - 1) * pageSize + rowIndex + 1 }}
            </td>
            <td
              v-for="(value, index) in row"
              :key="index"
              :class="{
                'null-cell': value == null,
                'numeric-cell': typeof value === 'number',
                'status-cell': [
                  'completed',
                  'pending',
                  'processing',
                  'cancelled',
                ].includes(value),
              }"
              :title="
                isLob(value, result.columns[index])
                  ? t('grid.full')
                  : text(value, index)
              "
              @dblclick="showCell(value, index)"
            >
              <button
                v-if="
                  isLob(value, result.columns[index]) && grid?.showLob === false
                "
                :aria-label="t('grid.full')"
                @click="showCell(value, index)"
              >
                ...
              </button>
              <span
                v-else-if="
                  ['completed', 'pending', 'processing', 'cancelled'].includes(
                    value,
                  )
                "
                :class="['status-tag', value]"
                ><span></span>{{ value }}</span
              ><template v-else>{{ text(value, index) }}</template>
            </td>
          </tr>
          <tr v-if="!visible.length">
            <td
              :colspan="result.columns.length + 1"
              class="empty-table"
            >
              {{ search ? t('results.noMatches') : t('results.noRows') }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div
      v-else-if="result"
      class="result-empty"
    >
      <span class="success-symbol"
        ><Icon
          name="CircleCheck"
          :size="28"
      /></span>
      <h3>{{ t('results.executed') }}</h3>
      <p>
        <template v-if="result.rowCount != null">
          {{ t('results.affected', { count: result.rowCount }) }}
          <span class="dot-separator">·</span>
        </template>
        {{ result.duration }} ms
      </p>
    </div>
    <div
      v-else
      class="result-empty"
    >
      <Icon
        :name="loading ? 'LoaderCircle' : 'Table2'"
        :size="32"
        :class="{ spinning: loading }"
      />
      <h3>{{ loading ? t('results.loading') : t('results.empty') }}</h3>
      <p>{{ loading ? t('results.loadingHint') : t('results.emptyHint') }}</p>
      <kbd v-if="!loading">Ctrl + Enter</kbd>
    </div>
    <LobDialog
      v-if="lob"
      :cell="lob"
      @close="lob = null"
    />
    <footer
      v-if="result?.columns?.length"
      class="grid-footer"
    >
      <span
        >{{ filtered.length ? (page - 1) * pageSize + 1 : 0 }}–{{
          Math.min(page * pageSize, filtered.length)
        }}
        {{ t('common.of') }} {{ filtered.length.toLocaleString(locale) }}
        {{ t('common.rows')
        }}<span
          v-if="result.truncated"
          class="muted"
        >
          · {{ t('results.truncated') }}</span
        ></span
      >
      <div class="pagination">
        <label
          >{{ t('results.pageSize') }}
          <select
            v-model.number="pageSize"
            :aria-label="t('results.pageSize')"
          >
            <option :value="25">25</option>
            <option :value="50">50</option>
            <option :value="100">100</option>
          </select></label
        ><span class="toolbar-divider"></span
        ><button
          class="icon-button"
          :disabled="page === 1"
          :aria-label="t('results.firstPage')"
          @click="page = 1"
        >
          <Icon
            name="ChevronsLeft"
            :size="15"
          /></button
        ><button
          class="icon-button"
          :disabled="page === 1"
          :aria-label="t('results.previousPage')"
          @click="page--"
        >
          <Icon
            name="ChevronLeft"
            :size="15"
          /></button
        ><span>{{ page }} / {{ pages }}</span
        ><button
          class="icon-button"
          :disabled="page === pages"
          :aria-label="t('results.nextPage')"
          @click="page++"
        >
          <Icon
            name="ChevronRight"
            :size="15"
          /></button
        ><button
          class="icon-button"
          :disabled="page === pages"
          :aria-label="t('results.lastPage')"
          @click="page = pages"
        >
          <Icon
            name="ChevronsRight"
            :size="15"
          />
        </button>
      </div>
    </footer>
  </div>
</template>
