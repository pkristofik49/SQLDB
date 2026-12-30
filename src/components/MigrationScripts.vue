<script setup>
import { ref } from 'vue';
import { t } from '../preferences';
import { highlightSql } from '../sql-highlight';
import Icon from './AppIcon.vue';

const props = defineProps({
  scripts: Array,
  config: Object,
  sequence: Boolean,
});
const collapsed = ref(false);
const feedback = ref({});
const destructive = props.scripts.some((s) => s.destructive);
const warning = props.sequence
  ? 'compare.sequence.warning'
  : destructive
    ? 'migration.destructive'
    : 'migration.preview';
async function copy(script) {
  try {
    await navigator.clipboard.writeText(script.sql);
    feedback.value = { [script.key]: 'monitor.copied' };
  } catch {
    feedback.value = { [script.key]: 'explorer.copyUnavailable' };
  }
}
</script>

<template>
  <div
    class="migration"
    :class="{ collapsed }"
  >
    <button
      class="migration-bar"
      :aria-expanded="!collapsed"
      @click="collapsed = !collapsed"
    >
      <Icon
        :name="collapsed ? 'ChevronRight' : 'ChevronDown'"
        :size="15"
      />
      <strong>{{ t('migration.title') }}</strong>
      <span :class="{ warning: destructive }">{{ t(warning) }}</span>
    </button>
    <div
      :inert="collapsed"
      class="migration-grid"
    >
      <section
        v-for="script in scripts"
        :key="script.key"
        :class="'migrate-' + script.key"
      >
        <div class="migration-heading">
          <strong>
            {{ t(`compare.${script.other}`) }} →
            {{ t(`compare.${script.key}`) }}
          </strong>
          <span :title="config[script.key].label + ' · ' + script.name">
            {{ config[script.key].label }} · {{ script.name }}
          </span>
          <button
            v-if="script.sql"
            class="icon-button"
            :aria-label="
              t('migration.copy') + ' · ' + t(`compare.${script.key}`)
            "
            :title="t('migration.copy')"
            @click="copy(script)"
          >
            <Icon
              :name="
                feedback[script.key] === 'monitor.copied' ? 'Check' : 'Copy'
              "
              :size="15"
            />
          </button>
        </div>
        <div
          v-if="feedback[script.key]"
          role="status"
        >
          {{ t(feedback[script.key]) }}
        </div>
        <div
          v-if="script.partial"
          class="warning"
        >
          {{ t('migration.partial') }}
        </div>
        <div
          v-if="script.orderDiff"
          class="warning"
        >
          {{ t('migration.order') }}
        </div>
        <pre
          v-if="script.sql"
          v-html="highlightSql(script.sql, config.engine)"
        ></pre>
      </section>
    </div>
  </div>
</template>

<style scoped>
.migration {
  border-top: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  flex: 0 0 35%;
  transition: flex-basis 175ms ease;
  min-height: min-content;
  font-size: 0.8125rem;
}
.migration.collapsed {
  flex-basis: 0;
}
.migration-bar,
.migration-heading {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 6px 12px;
  text-align: left;
}
.migration-bar {
  background: var(--bg);
  border-bottom: 1px solid var(--line);
}
.migration-bar strong,
.migration-heading strong {
  white-space: nowrap;
}
.migration-bar span,
.migration-heading span {
  color: var(--muted);
  font-size: 0.75rem;
}
.migration-heading span {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  flex: 1;
}
.migration-heading strong,
[role='status'] {
  color: var(--green);
}
.migration .warning {
  color: var(--theme-ink-dfa878, #dfa878);
}
.migration-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.collapsed .migration-grid {
  visibility: hidden;
}
section {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: auto;
}
section + section {
  border-left: 1px solid var(--line);
}
section .warning,
[role='status'] {
  padding: 2px 12px 6px;
  font-size: 0.75rem;
}
pre {
  overflow: auto;
  flex: 1;
  margin: 0;
  padding: 8px 12px;
  background: var(--sql-background);
  color: var(--sql-text);
  font: var(--sql-font-size) / var(--sql-leading, 1.5) var(--mono);
  white-space: pre;
}
@media (max-width: 650px) {
  .migration-heading {
    flex-wrap: wrap;
  }
  .migration-bar {
    flex-wrap: wrap;
  }
  .migration-heading span {
    display: none;
  }
}
</style>
