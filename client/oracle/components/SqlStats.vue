<script setup>
import { onMounted, ref, watch } from 'vue';
import { t, locale, messageText } from '../../preferences';
import Icon from '../../components/AppIcon.vue';
import SqlCode from '../../components/SqlCode.vue';

const props = defineProps({ sqlId: String, state: Object, blocked: Boolean });
const emit = defineEmits(['close', 'expired']);
const dialog = ref(null);
const report = ref({});
let pending = true;
const metrics = [
  'executions',
  'elapsed_time',
  'average',
  'cpu_time',
  'rows_processed',
  'buffer_gets',
  'disk_reads',
];
function metric(row, field) {
  let value = row[field];
  if (field === 'average') {
    if (!row.executions || row.elapsed_time == null) return '—';
    value = row.elapsed_time / row.executions;
  }
  if (value == null) return '—';
  if (['average', 'elapsed_time', 'cpu_time'].includes(field)) {
    const seconds = value / 1e6;
    return (
      seconds.toLocaleString(locale.value, {
        maximumFractionDigits: seconds < 1 ? 6 : 3,
      }) + ' s'
    );
  }
  return value.toLocaleString(locale.value);
}

async function load() {
  if (!pending || props.blocked || props.state.monitoring) return;
  pending = false;
  const session = props.state.sessionId;
  props.state.monitoring = true;
  try {
    const { rows } = await props.state.request('monitor', {
      method: 'POST',
      body: { view: 'sqlStats', sqlId: props.sqlId },
    });
    report.value.row = rows[0] ?? null;
  } catch (error) {
    if (error.status === 410) emit('expired', session);
    report.value.error = error.message;
  } finally {
    props.state.monitoring = false;
    report.value.done = true;
  }
}
watch(() => props.blocked, load);
onMounted(() => {
  dialog.value.showModal();
  load();
});
</script>

<template>
  <dialog
    ref="dialog"
    class="modal sql-stats"
    aria-labelledby="stats-heading"
    @close="emit('close')"
  >
    <div class="modal-heading">
      <h2 id="stats-heading">
        SQL ID <code>{{ sqlId }}</code>
      </h2>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        @click="dialog.close()"
      >
        <Icon name="X" />
      </button>
    </div>
    <p>{{ t('monitor.statsHint') }}</p>
    <section>
      <h3>{{ t('monitor.sqlStats') }}</h3>
      <p
        v-if="!report.done"
        role="status"
      >
        {{ t('monitor.loading') }}
      </p>
      <p
        v-else-if="report.error"
        role="alert"
        class="error-text"
      >
        {{ t('monitor.statsError') }} {{ messageText(report.error) }}
      </p>
      <p v-else-if="!report.row">
        {{ t('monitor.noCache') }}
      </p>
      <template v-else>
        <dl>
          <div
            v-for="field in metrics"
            :key="field"
          >
            <dt>{{ t(`monitor.${field}`) }}</dt>
            <dd>{{ metric(report.row, field) }}</dd>
          </div>
          <div>
            <dt>{{ t('monitor.versions') }}</dt>
            <dd>{{ report.row.version_count }}</dd>
          </div>
        </dl>
        <p>
          {{
            t('monitor.cacheTime', {
              first: report.row.first_load_time ?? '—',
              last: report.row.last_active_time ?? '—',
            })
          }}
        </p>
      </template>
    </section>
    <pre v-if="report.row?.statement_text"><SqlCode
      :sql="report.row.statement_text" database-type="oracle"
    /></pre>
  </dialog>
</template>

<style scoped>
.modal.sql-stats {
  width: 900px;
}
.modal-heading {
  margin-bottom: 4px;
}
h2 code {
  font-size: 0.9em;
  color: var(--green);
}
h3 {
  font-size: 0.95rem;
  margin: 18px 0 8px;
}
.sql-stats p {
  font-size: 0.8125rem;
  line-height: 1.5;
  margin: 8px 0;
}
dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr));
  border: 1px solid var(--line);
  border-radius: 6px;
  overflow: hidden;
  gap: 1px;
  background: var(--line);
}
dl div {
  background: var(--panel);
  padding: 9px 12px;
}
dt {
  font-size: 0.75rem;
  color: var(--muted);
}
dd {
  font: 0.9375rem var(--mono);
  margin: 4px 0 0;
  overflow-wrap: anywhere;
}
pre {
  background: var(--sql-background);
  color: var(--sql-text);
  margin: 16px 0 0;
  padding: 12px;
  overflow: auto;
  max-height: 26vh;
}
pre,
code {
  font: var(--sql-font-size) / var(--sql-leading, 1.5) var(--mono);
}
</style>
