<script setup>
import { ref, shallowRef, computed } from 'vue';
import { t } from '../../preferences';
import {
  percent,
  downloadReport,
  sourceRequest,
  sourceLines,
} from '../ut-reports';
import Icon from '../../components/AppIcon.vue';

const props = defineProps({ report: Object, schema: String, locked: Boolean });
const emit = defineEmits(['source']);
const { report } = props;
const view = ref('results');
const filter = ref('all');
const tests = computed(() =>
  report.tests.filter(
    (test) => filter.value === 'all' || test.status === filter.value,
  ),
);
const current = shallowRef(
  report.tests.find((test) => ['failure', 'error'].includes(test.status)) ??
    report.tests[0],
);
const file = shallowRef(null);
const code = shallowRef([]);
const unavailable = ref(false);
const missed = ref(false);
const visible = computed(() =>
  missed.value ? code.value.filter((row) => row.hit === false) : code.value,
);
function select(status) {
  view.value = 'results';
  filter.value = status;
  current.value = tests.value[0];
}
function inspect(entry) {
  const request = sourceRequest(entry.path, props.schema);
  file.value = entry;
  missed.value = false;
  code.value = [];
  unavailable.value = false;
  function show(rows) {
    if (file.value !== entry) return;
    if (rows.length) code.value = sourceLines(entry, rows);
    else {
      unavailable.value = true;
      code.value = Array.from(entry.lines, ([line, hit]) => ({ line, hit }));
    }
  }
  if (request) emit('source', request, show);
  else show([]);
}
function download() {
  const key = view.value === 'results' ? 'junit' : 'coverage';
  downloadReport(report.raw[key], report.path + '-' + key);
}
</script>

<template>
  <div class="ut-report">
    <div class="ut-tools">
      <strong :title="report.path">{{ report.path }}</strong>
      <span v-if="report.time">{{ report.time }} s</span>
      <button
        class="icon-button"
        :title="t('ut.download')"
        :aria-label="t('ut.download')"
        @click="download"
      >
        <Icon
          name="ArrowDownToLine"
          :size="16"
        />
      </button>
    </div>
    <div class="ut-tools ut-counts">
      <button
        v-for="(n, status) in report.counts"
        :key="status"
        :class="['ut-' + status]"
        :aria-pressed="view === 'results' && filter === status"
        @click="select(status)"
      >
        {{ t(`ut.${status}`) }} <b>{{ n }}</b>
      </button>
      <button
        v-if="report.coverage"
        :aria-pressed="view === 'coverage'"
        @click="view = 'coverage'"
      >
        {{ t('ut.coverage') }} <b>{{ percent(report.coverage) }}</b>
      </button>
    </div>
    <div
      v-if="report.coverageError"
      class="ut-note ut-bad"
    >
      {{ report.coverageError }}
    </div>
    <template v-if="view === 'results'">
      <div class="ut-grid">
        <table>
          <thead>
            <tr>
              <th>{{ t('ut.status') }}</th>
              <th>{{ t('ut.suite') }}</th>
              <th>{{ t('ut.test') }}</th>
              <th>{{ t('ut.assertions') }}</th>
              <th>{{ t('ut.time') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(test, i) in tests"
              :key="i"
              :class="{ chosen: current === test }"
              @click="current = test"
            >
              <td :class="'ut-' + test.status">{{ t(`ut.${test.status}`) }}</td>
              <td>{{ test.suite }}</td>
              <td>
                <button @click="current = test">{{ test.name }}</button>
              </td>
              <td>{{ test.assertions ?? '—' }}</td>
              <td>{{ test.time ? test.time + ' s' : '—' }}</td>
            </tr>
          </tbody>
        </table>
        <p
          v-if="!tests.length"
          class="ut-note"
        >
          {{ t('ut.noResults') }}
        </p>
      </div>
      <div
        v-if="current || report.output"
        class="ut-detail"
      >
        <strong v-if="current">{{ current.suite }} · {{ current.name }}</strong>
        <pre v-if="current">{{
          current.detail || t(`ut.${current.status}`)
        }}</pre>
        <pre v-if="report.output">{{ report.output }}</pre>
      </div>
    </template>
    <template v-else-if="!file">
      <div class="ut-note">
        {{ t('ut.lines') }}
        <b>{{ report.coverage.covered }} / {{ report.coverage.total }}</b>
      </div>
      <div class="ut-grid">
        <table>
          <thead>
            <tr>
              <th>{{ t('ut.object') }}</th>
              <th>{{ t('ut.lines') }}</th>
              <th>{{ t('ut.uncovered') }}</th>
              <th>{{ t('ut.coverage') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="entry in report.coverage.files"
              :key="entry.path"
              @click="!locked && inspect(entry)"
            >
              <td>
                <button
                  :disabled="locked"
                  @click.stop="inspect(entry)"
                >
                  {{ entry.path }}
                </button>
              </td>
              <td>{{ entry.covered }} / {{ entry.total }}</td>
              <td>{{ entry.total - entry.covered }}</td>
              <td>
                <progress
                  v-if="entry.total"
                  :max="entry.total"
                  :value="entry.covered"
                ></progress>
                {{ percent(entry) }}
              </td>
            </tr>
          </tbody>
        </table>
        <p
          v-if="!report.coverage.files.length"
          class="ut-note"
        >
          {{ t('ut.noCoverage') }}
        </p>
      </div>
    </template>
    <template v-else>
      <div class="ut-tools">
        <button @click="file = null">
          <Icon
            name="ChevronLeft"
            :size="15"
          />{{ t('ut.objects') }}
        </button>
        <strong :title="file.path">{{ file.path }}</strong>
        <span>{{ percent(file) }}</span>
        <label
          ><input
            v-model="missed"
            type="checkbox"
          />{{ t('ut.uncovered') }} ({{ file.total - file.covered }})</label
        >
      </div>
      <div
        v-if="unavailable"
        class="ut-note"
      >
        {{ t('ut.noSource') }}
      </div>
      <div class="ut-code">
        <div
          v-for="row in visible"
          :key="row.line"
          :class="{ hit: row.hit, miss: row.hit === false }"
        >
          <span
            >{{ row.line }}
            {{ row.hit == null ? ' ' : row.hit ? '✓' : '×' }}</span
          >
          <code v-html="row.html"></code>
        </div>
      </div>
    </template>
  </div>
</template>
