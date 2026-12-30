<script setup>
import { computed, ref, watch, useId } from 'vue';
import { projectAccountLabel } from '../connection-tree';
import { objectKinds } from '../explorer';
import { t, messageText } from '../preferences';
import { useComparison, sides, states } from '../use-comparison';
import { relations, packageTypes } from '../comparison';
import { groupResults, groupingModes } from '../comparison-results';
import Icon from './AppIcon.vue';
import CompareDiff from './CompareDiff.vue';
import '../compare.css';

const props = defineProps({
  active: Boolean,
  settings: Object,
  states: Array,
  engine: String,
  busy: Function,
});
const emit = defineEmits(['expired']);
const ui = props.settings;
const listId = useId();
const {
  connections,
  listing,
  listSchemas,
  schemaOptions,
  suggestions,
  options,
  choices,
  blocked,
  loading,
  error,
  compare,
  checked,
  partial,
  progress,
  cancelled,
  detail,
  inspect,
  edit,
} = useComparison(props, emit);
const limit = ref(200);
const grouped = ref(false);
const groupBy = ref('type');
const closed = ref(new Set());
// Animate opening/closing a group, but never leave stale rows in a new
// search, grouping or report while their exit transition finishes.
const tableVersion = ref(0);
watch(
  [grouped, groupBy, () => ui.filter, () => ui.search, () => ui.report],
  () => tableVersion.value++,
);
watch([groupBy, () => ui.report], () => closed.value.clear());
watch(
  () => [ui.filter, ui.search, ui.report],
  () => (limit.value = 200),
);
const relevant = computed(() =>
  ui.single
    ? options.value.filter((type) => type === ui.type)
    : options.value.filter((type) => ui.types.includes(type)),
);
const valid = computed(
  () =>
    relevant.value.length &&
    sides.every((key) => {
      const { schema, name } = ui[key];
      return schema && (!ui.single || name);
    }) &&
    (ui.source.session !== ui.target.session ||
      ui.source.schema !== ui.target.schema ||
      (ui.single && ui.source.name !== ui.target.name)),
);
const oracleDdl = computed(
  () => props.engine === 'oracle' && ui.mode === 'definition',
);
const flags = computed(() => {
  const keys = oracleDdl.value
    ? []
    : ['ignoreSpace', 'ignoreCase', 'ignoreComments'];
  if (props.engine !== 'sqlite') {
    keys.unshift('ignoreSchema');
    if (relevant.value.some((type) => relations.includes(type)))
      keys.push('includeComments');
    if (ui.mode === 'definition') {
      if (relevant.value.includes('TABLE')) keys.push('includeConstraints');
      if (oracleDdl.value && relevant.value.includes('TABLE'))
        keys.push('ignoreNoInmemory');
      if (oracleDdl.value && relevant.value.includes('INDEX'))
        keys.push('ignoreSysIndexNames');
      const physical = ['TABLE', 'INDEX', 'MATERIALIZED VIEW'];
      if (
        props.engine === 'oracle' &&
        relevant.value.some((type) => physical.includes(type))
      )
        keys.push('ignoreStorage');
    }
  }
  return keys;
});
function swap() {
  [ui.source, ui.target] = [ui.target, ui.source];
  choices();
}
function selectMode(single) {
  ui.single = single;
  if (single && ui.mode === 'names') ui.mode = 'definition';
  choices();
}
function chooseAccount(side) {
  side.schema = '';
  choices();
}
function schemaKey(event, id) {
  if (['ArrowDown', 'ArrowUp', 'Enter', ' ', 'F4'].includes(event.key))
    listSchemas(id);
}
function sourceName(event) {
  if (!ui.target.name || ui.target.name === ui.source.name)
    ui.target.name = event.target.value;
  ui.source.name = event.target.value;
}
function statusMatches(row, key) {
  if (key === 'all') return true;
  if (key === 'changes') return !['equal', 'both'].includes(row.status);
  return row.status === key;
}
const filters = computed(() =>
  ['all', 'changes', ...states]
    .map((key) => ({
      key,
      count: ui.report.rows.filter((row) => statusMatches(row, key)).length,
    }))
    .filter(({ key, count }) => count || ['all', 'changes'].includes(key)),
);
const filtered = computed(() => {
  const query = ui.search.trim().toUpperCase();
  return ui.report.rows.filter(
    (row) =>
      statusMatches(row, ui.filter) &&
      (!query ||
        [row.type, row.source?.name, row.target?.name].some((s) =>
          s?.toUpperCase().includes(query),
        )),
  );
});
const page = computed(() =>
  grouped.value
    ? groupResults(filtered.value, groupBy.value, closed.value, limit.value)
    : {
        visible: filtered.value.slice(0, limit.value).map((row) => ({ row })),
        more: filtered.value.length > limit.value,
      },
);
const allClosed = computed(() => page.value.allClosed);
const groupAction = computed(() =>
  t(allClosed.value ? 'monitor.expand' : 'monitor.collapse'),
);
function toggleAll() {
  closed.value = new Set(allClosed.value ? [] : page.value.ids);
}
function rowKey({ id, row }) {
  return id ?? JSON.stringify([row.type, row.source?.name, row.target?.name]);
}
function toggleGroup(id) {
  if (!closed.value.delete(id)) closed.value.add(id);
}
function selectRows(rows, enabled) {
  for (const row of rows)
    if (enabled) checked.add(row);
    else checked.delete(row);
}
function groupLabel({ field, value }) {
  return field === 'status' ? t(`compare.${value}`) : value;
}
function groupPath(group) {
  return group.parent
    ? groupLabel(group.parent) + ' · ' + groupLabel(group)
    : groupLabel(group);
}
</script>

<template>
  <section class="comparison panel">
    <div
      v-if="error"
      class="compare-message"
      role="alert"
    >
      {{ messageText(error) }}
      <button
        v-if="!ui.report"
        class="button secondary compact"
        :disabled="loading || blocked"
        @click="edit"
      >
        {{ t('compare.retry') }}
      </button>
    </div>
    <div
      v-if="loading && !listing"
      class="compare-progress"
      role="status"
    >
      <Icon
        name="LoaderCircle"
        class="spinning"
        :size="16"
      />
      <template v-if="progress">
        {{ progress.type }} · {{ progress.done }} / {{ progress.total }}
        <progress
          :max="progress.total"
          :value="progress.done"
        ></progress>
        <button
          class="button secondary compact"
          :disabled="cancelled"
          @click="cancelled = true"
        >
          {{ t('common.cancel') }}
        </button>
      </template>
      <template v-else>{{ t('compare.loading') }}</template>
    </div>
    <template v-if="!ui.report">
      <div class="compare-bar">
        <button
          v-for="mode in [false, true]"
          :key="String(mode)"
          :aria-pressed="ui.single === mode"
          :disabled="loading"
          @click="selectMode(mode)"
        >
          <Icon
            :name="mode ? 'FileCode2' : 'Database'"
            :size="15"
          />
          {{ t(mode ? 'compare.object' : 'compare.schema') }}
        </button>
      </div>
      <fieldset
        :disabled="loading && !listing"
        class="compare-form"
      >
        <label
          v-if="ui.single"
          class="compare-field"
        >
          {{ t('compare.type') }}
          <select
            v-model="ui.type"
            @change="choices"
          >
            <option
              v-for="type in options"
              :key="type"
            >
              {{ type }}
            </option>
          </select>
        </label>
        <div class="compare-sides">
          <template
            v-for="key in sides"
            :key="key"
          >
            <button
              v-if="key === 'target'"
              class="icon-button"
              :title="t('compare.swap')"
              :aria-label="t('compare.swap')"
              @click="swap"
            >
              <Icon name="ArrowRightLeft" />
            </button>
            <div
              class="compare-side"
              :class="key"
            >
              <strong>{{ t(`compare.${key}`) }}</strong>
              <label class="compare-field">
                {{ t('compare.connection') }}
                <select
                  v-model="ui[key].session"
                  @change="chooseAccount(ui[key])"
                >
                  <option
                    v-for="s in connections"
                    :key="s.sessionId"
                    :value="s.sessionId"
                  >
                    {{ projectAccountLabel(s.profile) }}
                  </option>
                </select>
              </label>
              <label class="compare-field">
                {{ t('explorer.schema') }}
                <select
                  v-model="ui[key].schema"
                  :aria-busy="listing === ui[key].session"
                  @pointerdown.left="listSchemas(ui[key].session)"
                  @keydown="schemaKey($event, ui[key].session)"
                  @click="listSchemas(ui[key].session)"
                  @change="choices"
                >
                  <option
                    v-if="!ui[key].schema"
                    disabled
                    value=""
                  >
                    {{ t('compare.choose') }}
                  </option>
                  <option
                    v-for="name in schemaOptions(ui[key])"
                    :key="name"
                    :value="name"
                  >
                    {{ name }}
                  </option>
                  <option
                    v-if="listing === ui[key].session"
                    disabled
                  >
                    {{ t('compare.loading') }}
                  </option>
                </select>
              </label>
              <label
                v-if="ui.single"
                class="compare-field"
              >
                {{ t('compare.name') }}
                <input
                  type="text"
                  :list="listId + key"
                  :value="ui[key].name"
                  autocomplete="off"
                  @input="
                    key === 'source'
                      ? sourceName($event)
                      : (ui.target.name = $event.target.value)
                  "
                />
                <datalist :id="listId + key">
                  <option
                    v-for="name in suggestions[key]"
                    :key="name"
                    :value="name"
                  ></option>
                </datalist>
              </label>
            </div>
          </template>
        </div>
        <p v-if="engine === 'sqlite' && connections.length < 2 && !ui.single">
          {{ t('compare.second') }}
        </p>
        <p v-else-if="blocked && !loading">{{ t('compare.unavailable') }}</p>
        <div class="compare-modes">
          <strong>{{ t('compare.mode') }}</strong>
          <label
            v-for="mode in ui.single
              ? ['definition', 'structure']
              : ['definition', 'structure', 'names']"
            :key="mode"
          >
            <input
              v-model="ui.mode"
              type="radio"
              :value="mode"
              @change="choices"
            />{{ t(`compare.${mode}`) }}
          </label>
        </div>
        <template v-if="!ui.single">
          <div class="compare-modes">
            <strong>{{ t('compare.types') }}</strong>
            <button @click="ui.types = [...options]">
              {{ t('compare.all') }}
            </button>
            <button @click="ui.types = []">{{ t('compare.none') }}</button>
          </div>
          <div class="compare-options">
            <label
              v-for="type in options"
              :key="type"
            >
              <input
                v-model="ui.types"
                type="checkbox"
                :value="type"
              />
              {{ t(objectKinds[type].labelKey) }}
            </label>
          </div>
          <div class="compare-masks">
            <label
              v-for="key in ['pattern', 'exclude']"
              :key="key"
              class="compare-field"
            >
              {{ t(`compare.${key}`) }}
              <input
                type="text"
                v-model="ui[key]"
                :placeholder="key === 'pattern' ? 'APP_*, ORDERS' : 'TMP_*'"
              />
            </label>
          </div>
          <p>{{ t('compare.masks') }}</p>
        </template>
        <div
          v-if="
            engine === 'oracle' &&
            relevant.some((type) => packageTypes.includes(type))
          "
          class="compare-modes"
        >
          <label>
            <input
              type="checkbox"
              v-model="ui.mergePackages"
            />
            {{ t('compare.mergePackages') }}
          </label>
        </div>
        <template v-if="ui.mode !== 'names'">
          <strong>{{ t('compare.rules') }}</strong>
          <div class="compare-options rules">
            <label
              v-for="flag in flags"
              :key="flag"
            >
              <input
                v-model="ui[flag]"
                type="checkbox"
              />
              {{
                t(
                  (flag.startsWith('include') ? 'definition.' : 'compare.') +
                    flag,
                )
              }}
            </label>
          </div>
          <fieldset
            v-if="ui.mode === 'definition' && relevant.includes('SEQUENCE')"
            class="compare-code-rules sequence-rules"
          >
            <legend>{{ t('objects.sequence') }}</legend>
            <div class="compare-options rules">
              <template
                v-for="(_, key) in ui.sequence"
                :key="key"
              >
                <label v-if="key !== 'recreate' || engine === 'oracle'">
                  <input
                    v-model="ui.sequence[key]"
                    type="checkbox"
                  />
                  {{ t(`compare.sequence.${key}`) }}
                </label>
              </template>
            </div>
            <p v-if="ui.sequence.compareCurrent">
              {{ t(`compare.sequence.${engine}Hint`) }}
            </p>
          </fieldset>
          <fieldset
            v-if="oracleDdl"
            class="compare-code-rules"
          >
            <legend>{{ t('compare.oracleCode') }}</legend>
            <div class="compare-options rules">
              <label
                v-for="(_, key) in ui.oracleCode"
                :key="key"
              >
                <input
                  v-model="ui.oracleCode[key]"
                  type="checkbox"
                />
                {{ t(`compare.oracleCode.${key}`) }}
              </label>
            </div>
          </fieldset>
        </template>
      </fieldset>
      <div class="compare-actions">
        <span>{{ t('compare.hint') }}</span>
        <button
          class="button primary compact"
          :disabled="loading || blocked || !valid"
          @click="compare"
        >
          <Icon
            name="Columns2"
            :size="16"
          />{{ t('compare.run') }}
        </button>
      </div>
    </template>
    <template v-else>
      <div class="compare-actions">
        <button
          class="button secondary compact"
          :disabled="loading"
          @click="edit"
        >
          <Icon
            name="Settings2"
            :size="15"
          />
          {{ t('compare.edit') }}
        </button>
        <span
          >{{ ui.source.schema }} → {{ ui.target.schema }} ·
          {{ t(`compare.${ui.mode}`) }}</span
        >
        <button
          class="button primary compact"
          @click="compare"
          :disabled="loading || blocked"
        >
          <Icon
            name="RefreshCw"
            :size="15"
          />{{
            partial
              ? t('compare.repeat') + ' (' + checked.size + ')'
              : t('compare.runAll')
          }}
        </button>
      </div>
      <div class="compare-bar results">
        <button
          v-for="item in filters"
          :key="item.key"
          :aria-pressed="item.key === ui.filter"
          @click="ui.filter = item.key"
        >
          {{ t(`compare.${item.key}`) }} <b>{{ item.count }}</b>
        </button>
        <div class="compare-grouping">
          <label
            ><input
              v-model="grouped"
              type="checkbox"
            />
            {{ t('monitor.groupBy') }}</label
          >
          <select
            v-model="groupBy"
            :aria-label="t('monitor.groupField')"
            @change="grouped = true"
          >
            <option
              v-for="key in groupingModes"
              :key="key"
              :value="key"
            >
              {{ t(`compare.${key}`) }}
            </option>
          </select>
          <button
            v-if="grouped && filtered.length"
            class="icon-button"
            :aria-label="groupAction"
            :title="groupAction"
            @click="toggleAll"
          >
            <Icon
              :name="allClosed ? 'ChevronDown' : 'ChevronUp'"
              :size="14"
            />
          </button>
        </div>
        <input
          v-model="ui.search"
          type="search"
          :placeholder="t('compare.search')"
          :aria-label="t('compare.search')"
        />
      </div>
      <div class="compare-list">
        <table class="result-table">
          <thead>
            <tr>
              <th class="compare-check">
                <input
                  type="checkbox"
                  :aria-label="t('compare.selectAll')"
                  :title="t('compare.selectAll')"
                  :checked="!!checked.size && !partial"
                  :indeterminate="partial"
                  :disabled="loading || !ui.report.rows.length"
                  @change="selectRows(ui.report.rows, $event.target.checked)"
                />
              </th>
              <th>{{ t('compare.status') }}</th>
              <th>{{ t('compare.type') }}</th>
              <th
                v-for="key in sides"
                :key="key"
              >
                {{ t(`compare.${key}`) }} · {{ ui.report.config[key].label }} ·
                {{ ui[key].schema }}
              </th>
            </tr>
          </thead>
          <TransitionGroup
            :key="tableVersion"
            tag="tbody"
            name="compare-rows"
            :css="grouped"
          >
            <template
              v-for="item in page.visible"
              :key="rowKey(item)"
            >
              <tr
                v-if="!item.row"
                class="compare-group"
                :data-depth="item.depth"
                @click="toggleGroup(item.id)"
              >
                <td @click.stop>
                  <input
                    type="checkbox"
                    :aria-label="groupPath(item)"
                    :checked="item.rows.every((r) => checked.has(r))"
                    :indeterminate="
                      item.rows.some((r) => checked.has(r)) &&
                      !item.rows.every((r) => checked.has(r))
                    "
                    :disabled="loading"
                    @change="selectRows(item.rows, $event.target.checked)"
                  />
                </td>
                <td colspan="4">
                  <button
                    :aria-expanded="!closed.has(item.id)"
                    :title="groupPath(item)"
                  >
                    <Icon
                      :name="
                        closed.has(item.id) ? 'ChevronRight' : 'ChevronDown'
                      "
                      :size="14"
                    />
                    {{ groupLabel(item) }} ({{ item.rows.length }})
                  </button>
                </td>
              </tr>
              <tr
                v-else
                :data-depth="item.depth"
                :class="[item.row.status, { checked: checked.has(item.row) }]"
                @click="inspect(item.row)"
              >
                <td @click.stop>
                  <input
                    type="checkbox"
                    :checked="checked.has(item.row)"
                    :disabled="loading"
                    :aria-label="
                      item.row.type +
                      ' · ' +
                      (item.row.source ?? item.row.target).name
                    "
                    @change="selectRows([item.row], $event.target.checked)"
                  />
                </td>
                <td>
                  <button :disabled="loading">
                    <Icon
                      name="Columns2"
                      :size="14"
                    />
                    {{ t(`compare.${item.row.status}`) }}
                  </button>
                </td>
                <td>{{ item.row.type }}</td>
                <td
                  v-for="key in sides"
                  :key="key"
                >
                  {{ item.row[key]?.name ?? '—' }}
                </td>
              </tr>
            </template>
          </TransitionGroup>
        </table>
        <p v-if="!filtered.length">
          {{
            t(
              !ui.search && ui.filter === 'changes'
                ? 'compare.identical'
                : 'compare.empty',
            )
          }}
        </p>
        <button
          v-if="page.more"
          class="button secondary compact"
          @click="limit += 200"
        >
          {{ t('monitor.more') }}
        </button>
      </div>
    </template>
    <CompareDiff
      v-if="active && detail"
      :row="detail"
      :config="ui.report.config"
      @close="detail = null"
    />
  </section>
</template>
