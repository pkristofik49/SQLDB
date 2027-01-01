<script setup>
import { onMounted, ref, computed, nextTick } from 'vue';
import { t, messageText } from '../preferences';
import { alignLines, comparisonKeys } from '../comparison';
import { contextRows, paintDifferences } from '../diff-display';
import { migrationScripts } from '../migrations';
import { indexOptions } from '../oracle/indexes';
import MigrationScripts from './MigrationScripts.vue';
import Icon from './AppIcon.vue';

const props = defineProps({ row: Object, config: Object });
const emit = defineEmits(['close']);
const dialog = ref(null);
const selected = ref(0);
const { row, config } = props;
const scripts = migrationScripts(row, config)?.reverse();
const compact = ref(false);
const keys = ['source', 'target'];
const sides = keys.map((key) => {
  const item = row[key];
  const args = [
    item?.text ?? '',
    config.engine,
    config[key].schema,
    indexOptions(row, config),
    row.type,
  ];
  return {
    key,
    item,
    args,
    lines: item?.text == null ? [] : comparisonKeys(...args),
    html: [],
  };
});
const aligned = alignLines(sides[0].lines, sides[1].lines);
const blocks = [];
let changed = false;
for (let i = 0; i < aligned.length; i++) {
  const line = aligned[i];
  const ignored =
    config.ignoreSpace &&
    sides.every((side, k) => line[k] == null || !side.lines[line[k]]);
  if (
    ignored ||
    row.status === 'equal' ||
    row.source?.error ||
    row.target?.error
  )
    line[2] = false;
  if (line[2] && !changed) blocks.push(i);
  changed = line[2];
}
paintDifferences(sides, aligned);
const visible = computed(() => contextRows(aligned, compact.value));
async function toggleCompact() {
  compact.value = !compact.value;
  await nextTick();
  matchWidths();
  move(0);
}
function move(step) {
  if (!blocks.length) return;
  selected.value = (selected.value + step + blocks.length) % blocks.length;
  for (const pane of dialog.value.querySelectorAll('.diff-scroll')) {
    const line = pane.querySelector(
      '[data-index="' + blocks[selected.value] + '"]',
    );
    if (!line) continue;
    pane.scrollTop = line.offsetTop - pane.clientHeight / 3;
  }
}
function sync(event) {
  const pane = event.currentTarget;
  for (const other of dialog.value.querySelectorAll('.diff-scroll')) {
    if (pane === other) continue;
    if (other.scrollTop !== pane.scrollTop) other.scrollTop = pane.scrollTop;
    if (other.scrollLeft !== pane.scrollLeft)
      other.scrollLeft = pane.scrollLeft;
  }
}
function matchWidths() {
  if (!dialog.value) return;
  const code = [...dialog.value.querySelectorAll('.diff-code')];
  if (code.length !== 2) return;
  for (const el of code) el.style.minWidth = '';
  // Both scrollbars need the same range, even when one side has short lines.
  const width = Math.max(...code.map((el) => el.scrollWidth));
  for (const el of code) el.style.minWidth = width + 'px';
}
onMounted(() => {
  dialog.value.showModal();
  matchWidths();
  document.fonts.ready.then(matchWidths);
  move(0);
});
</script>

<template>
  <dialog
    ref="dialog"
    class="modal compare-diff"
    aria-labelledby="diff-title"
    @close="emit('close')"
  >
    <header>
      <h2 id="diff-title">{{ row.type }} · {{ t(`compare.${row.status}`) }}</h2>
      <template v-if="blocks.length">
        <button
          class="icon-button"
          :aria-label="t('compare.compact')"
          :aria-pressed="compact"
          :title="t(compact ? 'compare.expand' : 'compare.compact')"
          @click="toggleCompact"
        >
          <Icon :name="compact ? 'ChevronsUpDown' : 'ChevronsDownUp'" />
        </button>
        <button
          class="icon-button"
          :aria-label="t('compare.prev')"
          :title="t('compare.prev')"
          @click="move(-1)"
        >
          <Icon name="ChevronUp" />
        </button>
        <span>{{ selected + 1 }} / {{ blocks.length }}</span>
        <button
          class="icon-button"
          :aria-label="t('compare.next')"
          :title="t('compare.next')"
          @click="move(1)"
        >
          <Icon name="ChevronDown" />
        </button>
      </template>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        @click="dialog.close()"
      >
        <Icon name="X" />
      </button>
    </header>
    <div class="diff-grid">
      <section
        v-for="({ key, item, html }, i) in sides"
        :key="key"
        :class="key"
      >
        <div class="diff-heading">
          <strong>{{ t(`compare.${key}`) }}</strong>
          {{ config[key].label }} · {{ config[key].schema
          }}<template v-if="item">.{{ item.name }}</template>
        </div>
        <p
          v-if="!item || item.error"
          class="compare-message"
        >
          {{ item ? messageText(item.error) : t('compare.absent') }}
        </p>
        <div
          v-else
          class="diff-scroll"
          @scroll="sync"
        >
          <div class="diff-code">
            <template
              v-for="({ pair, index, skip }, n) in visible"
              :key="n"
            >
              <div
                v-if="skip"
                class="diff-elision"
              >
                {{ t('compare.omitted', { count: skip }) }}
              </div>
              <div
                v-else
                :data-index="index"
                :class="{
                  changed: pair[2],
                  gap: pair[i] == null,
                  focus: blocks[selected] === index,
                }"
              >
                <span>{{ pair[i] == null ? '' : pair[i] + 1 }}</span>
                <code
                  v-if="pair[i] != null"
                  v-html="html[pair[i]]"
                ></code>
              </div>
            </template>
          </div>
        </div>
      </section>
    </div>
    <MigrationScripts
      v-if="scripts"
      :scripts="scripts"
      :config="config"
      :sequence="row.type === 'SEQUENCE'"
    />
  </dialog>
</template>
