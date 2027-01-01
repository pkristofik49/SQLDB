<script setup>
import { computed, ref, shallowRef, watch } from 'vue';
import { t, messageText } from '../../preferences';
import { results, coverageReport } from '../ut-reports';
import Icon from '../../components/AppIcon.vue';
import UnitReport from './UnitReport.vue';
import '../utplsql.css';

const props = defineProps({
  settings: Object,
  state: Object,
  blocked: Boolean,
});
const emit = defineEmits(['expired']);
const { state, settings } = props;
const schema = ref(settings.schema ?? '');
const schemas = ref([]);
const catalog = shallowRef([]);
const search = ref('');
const selected = ref('');
const coverage = ref(false);
const coverageSchema = ref('');
const report = shallowRef(null);
const error = ref('');
const pending = ref('');
const locked = computed(() => settings.loading || props.blocked);
const path = computed(() =>
  [schema.value, selected.value].filter(Boolean).join('.'),
);
const suites = computed(() => {
  const groups = new Map();
  const term = search.value.trim().toUpperCase();
  for (const row of catalog.value) {
    const { suite, test_name, description } = row;
    const label = [suite, test_name, description].join(' ').toUpperCase();
    if (!label.includes(term)) continue;
    if (!groups.has(suite)) groups.set(suite, []);
    groups.get(suite).push(row);
  }
  return [...groups];
});

async function operation(action, fn) {
  if (locked.value) return;
  settings.loading = true;
  state.testing = true;
  pending.value = action;
  error.value = '';
  try {
    await fn();
  } catch (e) {
    error.value = e.message;
    if (e.status === 410) emit('expired', state.sessionId);
  } finally {
    pending.value = '';
    settings.loading = false;
    state.testing = false;
  }
}
function request(body) {
  return state.request('utplsql', { method: 'POST', body });
}

function refresh() {
  return operation('list', async () => {
    report.value = null;
    catalog.value = [];
    selected.value = '';
    search.value = '';
    if (!schemas.value.length) {
      schemas.value = await state.request('schemas?includeCurrent=1');
      const p = state.profile;
      const own = (p.proxySchema || p.username)?.toUpperCase();
      if (!schemas.value.includes(schema.value))
        schema.value = schemas.value.includes(own)
          ? own
          : state.objects[0]?.schema || '';
    }
    coverageSchema.value = schema.value;
    if (schema.value)
      catalog.value = await request({ action: 'list', schema: schema.value });
  });
}
if (props.blocked) watch(() => props.blocked, refresh, { once: true });
else refresh();

function run() {
  if (state.profile.readOnly || !catalog.value.length) return;
  return operation('run', async () => {
    report.value = null;
    const [suite, test] = selected.value ? selected.value.split('.') : [];
    const raw = await request({
      action: 'run',
      schema: schema.value,
      suite,
      test,
      coverage: coverage.value,
      coverageSchema: coverage.value ? coverageSchema.value : undefined,
    });
    const data = { path: path.value, raw, ...results(raw.junit) };
    if (coverage.value) {
      data.owner = coverageSchema.value;
      try {
        data.coverage = coverageReport(raw.coverage);
      } catch (e) {
        data.coverageError = e.message;
      }
    }
    report.value = data;
  });
}
function loadSource(body, done) {
  operation('source', async () => {
    try {
      done(await request(body));
    } catch (e) {
      done([]);
      throw e;
    }
  });
}
</script>

<template>
  <section class="panel ut-panel">
    <header class="ut-tools">
      <label
        >{{ t('explorer.schema') }}
        <select
          v-model="schema"
          :disabled="locked"
          @change="refresh"
        >
          <option
            value=""
            disabled
          >
            {{ t('compare.choose') }}
          </option>
          <option
            v-for="name in schemas"
            :key="name"
          >
            {{ name }}
          </option>
        </select>
      </label>
      <button
        class="icon-button"
        :title="t('ut.refresh')"
        :aria-label="t('ut.refresh')"
        :disabled="locked"
        @click="refresh"
      >
        <Icon
          name="RefreshCw"
          :size="15"
        />
      </button>
      <label>
        <input
          type="checkbox"
          v-model="coverage"
          :disabled="locked || state.profile.readOnly"
        />
        {{ t('ut.coverage') }}
      </label>
      <label v-if="coverage">
        {{ t('ut.owner') }}
        <select
          v-model="coverageSchema"
          :disabled="locked"
        >
          <option
            v-for="name in schemas"
            :key="name"
          >
            {{ name }}
          </option>
        </select>
      </label>
      <button
        class="button primary"
        :disabled="locked || !catalog.length || state.profile.readOnly"
        @click="run"
      >
        <Icon
          :name="pending === 'run' ? 'LoaderCircle' : 'Play'"
          :class="{ spinning: pending === 'run' }"
          :size="14"
        />
        {{ t(pending === 'run' ? 'ut.running' : 'ut.run') }}
      </button>
      <strong :title="path">{{ path }}</strong>
    </header>
    <div
      v-if="state.profile.readOnly"
      class="ut-note"
    >
      {{ t('error.utReadOnly') }}
    </div>
    <div
      v-if="error"
      role="alert"
      class="ut-note ut-bad"
    >
      {{ messageText(error) }}
      <div v-if="!catalog.length">{{ t('ut.install') }}</div>
    </div>
    <div class="ut-layout">
      <aside class="ut-tree">
        <input
          v-model="search"
          type="search"
          :placeholder="t('ut.search')"
          :aria-label="t('ut.search')"
        />
        <p v-if="pending === 'list'">{{ t('ut.list') }}</p>
        <p v-else-if="!catalog.length && !error">{{ t('ut.empty') }}</p>
        <template v-if="catalog.length">
          <button
            :disabled="settings.loading"
            :aria-pressed="!selected"
            @click="selected = ''"
          >
            <Icon
              name="Database"
              :size="14"
            />{{ t('ut.whole') }} ({{ catalog.length }})
          </button>
          <details
            v-for="[name, tests] in suites"
            :key="name"
            :open="!!search || suites.length === 1"
          >
            <summary>
              <button
                :disabled="settings.loading"
                :aria-pressed="selected === name"
                :title="name"
                @click="selected = name"
              >
                <span>{{ name }}</span> ({{ tests.length }})
              </button>
            </summary>
            <button
              class="ut-leaf"
              v-for="row in tests"
              :key="row.test_name"
              :disabled="settings.loading || !!row.disabled"
              :title="
                [row.test_name, row.description].filter(Boolean).join(' · ')
              "
              :aria-pressed="selected === name + '.' + row.test_name"
              @click="selected = name + '.' + row.test_name"
            >
              <Icon
                name="FlaskConical"
                :size="13"
              />
              <span>{{ row.test_name }}</span>
            </button>
          </details>
        </template>
      </aside>
      <UnitReport
        v-if="report"
        :report="report"
        :schema="report.owner"
        :locked="locked"
        @source="loadSource"
      />
      <div
        v-else
        class="ut-intro"
      >
        <Icon
          :name="pending ? 'LoaderCircle' : 'FlaskConical'"
          :class="{ spinning: !!pending }"
          :size="26"
        />
        <strong>{{
          t(pending === 'run' ? 'ut.running' : pending ? 'ut.list' : 'ut.title')
        }}</strong>
        <p v-if="!pending">{{ t('ut.intro') }}</p>
        <p v-if="!state.profile.readOnly">{{ t('ut.warning') }}</p>
      </div>
    </div>
  </section>
</template>
