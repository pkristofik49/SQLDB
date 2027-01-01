<script setup>
import { computed } from 'vue';
import { themeStyles } from '../appearance';
import { t } from '../preferences';
import Icon from './AppIcon.vue';
import SqlCode from './SqlCode.vue';

const props = defineProps({ draft: Object, palette: Object });
const style = computed(() => ({
  '--mono': "'IBM Plex Mono',Consolas,monospace",
  '--sql-font-size': matchMedia('(max-width: 900px)').matches ? '13px' : '14px',
  '--sql-leading': 1.5,
  ...themeStyles(props.draft, props.palette),
}));
</script>
<template>
  <div
    class="sample"
    :style="style"
    :aria-label="t('display.preview')"
  >
    <div class="sample-tree">
      <strong
        ><Icon
          name="Database"
          :size="14"
        />SQLDB</strong
      >
      <span
        ><Icon
          name="Table2"
          :size="13"
        />
        orders</span
      >
    </div>
    <div class="sample-code">
      <div class="sample-tab">
        <Icon
          name="FileCode2"
          :size="13"
        />
        {{ t('editor.title') }}
        <span>{{ t('display.preview') }}</span>
      </div>
      <div class="sample-source">
        <div>
          <i>1</i
          ><SqlCode sql="SELECT id, UPPER('SQLDB'), CAST(42 AS NUMBER)" />
        </div>
        <div><i>2</i><SqlCode sql="FROM orders; -- SQL" /></div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.sample {
  display: flex;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--theme-border-293033);
  color: var(--theme-ink-dce1df);
  background: var(--theme-surface-101416);
  font-size: 1rem;
}
.sample-tree {
  background: var(--theme-surface-141a1d);
  border-right: 1px solid var(--theme-border-293033);
  width: 26%;
  padding: 12px;
}
.sample-tree strong,
.sample-tree span,
.sample-tab {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 0.8em;
}
.sample-tree strong {
  color: var(--theme-accent-a4e7bd);
}
.sample-tree span {
  margin: 12px 0 0 9px;
  color: var(--theme-ink-88988f);
}
.sample-code {
  flex: 1;
  min-width: 0;
}
.sample-tab {
  padding: 6px 12px;
  color: var(--theme-ink-7f8a8b);
  background: var(--theme-surface-171d1f);
  border-bottom: 1px solid var(--theme-border-293033);
}
.sample-tab span {
  margin-left: auto;
  font-size: 0.88em;
}
.sample-source {
  font: var(--sql-font-size) / var(--sql-leading) var(--mono);
  color: var(--sql-text);
  background: var(--sql-editor-background);
  padding: 6px 10px;
  overflow: auto;
  white-space: nowrap;
}
.sample-source code {
  font: inherit;
}
i {
  font-style: normal;
  color: var(--sql-gutter);
  margin-right: 1em;
}
@media (max-width: 600px), (max-height: 620px) {
  .sample-tree,
  .sample-tab {
    display: none;
  }
}
</style>
