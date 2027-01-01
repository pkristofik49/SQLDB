<script setup>
import { t, syntaxTheme, messageText } from '../preferences';
import { highlightSql } from '../sql-highlight';
import {
  computed,
  ref,
  watch,
  nextTick,
  onMounted,
  onBeforeUnmount,
} from 'vue';
const props = defineProps({
  modelValue: String,
  databaseType: String,
  disabled: Boolean,
  marks: Object,
  breakpoints: Set,
  pausedLine: Number,
  showLineNumbers: { type: Boolean, default: true },
  batchCursor: Number,
  viewport: Object,
});
const emit = defineEmits([
  'update:modelValue',
  'toggle-breakpoint',
  'run',
  'run-current',
  'run-script',
]);
const input = ref(null),
  highlight = ref(null),
  gutter = ref(null),
  position = ref({ line: 1, column: 1 });
const sqlLines = computed(() => (props.modelValue || '').split('\n').length);
const lines = computed(() => Math.max(sqlLines.value, 9));
const html = computed(
  () => highlightSql(props.modelValue, props.databaseType) + '\n',
);
function sync() {
  highlight.value.scrollTop = input.value.scrollTop;
  highlight.value.scrollLeft = input.value.scrollLeft;
  gutter.value.scrollTop = input.value.scrollTop;
}
function cursor() {
  const { value, selectionStart, selectionEnd, selectionDirection } =
    input.value;
  const caret =
    selectionDirection === 'forward' ? selectionEnd : selectionStart;
  const part = value.slice(0, caret).split('\n');
  position.value = { line: part.length, column: part.at(-1).length + 1 };
}
function saveSelection() {
  const field = input.value;
  const { value, selectionStart, selectionEnd, selectionDirection } = field;
  const { scrollTop, scrollLeft } = field;
  return () => {
    if (input.value !== field || field.value !== value) return;
    field.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    field.scrollTop = scrollTop;
    field.scrollLeft = scrollLeft;
    cursor();
    sync();
  };
}
function moveToBatchCursor(offset, focus) {
  if (offset == null) return;
  const field = input.value;
  if (focus) field.focus({ preventScroll: true });
  field.setSelectionRange(offset, offset);
  cursor();
  const row = gutter.value.children[position.value.line - 1];
  if (row) {
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < field.scrollTop || bottom > field.scrollTop + field.clientHeight)
      field.scrollTop = top - (field.clientHeight - row.offsetHeight) / 2;
  }
  sync();
}
onBeforeUnmount(() => {
  const field = input.value;
  if (!props.viewport || !field) return;
  Object.assign(props.viewport, {
    selection: [
      field.selectionStart,
      field.selectionEnd,
      field.selectionDirection,
    ],
    top: field.scrollTop,
    left: field.scrollLeft,
    batch: props.batchCursor,
  });
});
onMounted(() => {
  const saved = props.viewport;
  if (!saved?.selection || saved.batch !== props.batchCursor)
    return moveToBatchCursor(props.batchCursor, false);
  input.value.setSelectionRange(...saved.selection);
  input.value.scrollTop = saved.top;
  input.value.scrollLeft = saved.left;
  cursor();
  sync();
});
watch(
  () => props.batchCursor,
  (offset) => moveToBatchCursor(offset, true),
  { flush: 'post' },
);
function insertOutputLine() {
  const field = input.value;
  const { value, selectionStart, selectionEnd, selectionDirection } = field;
  const caret =
    selectionDirection === 'backward' ? selectionStart : selectionEnd;
  const start = value.slice(0, caret).lastIndexOf('\n') + 1;
  const newline = value.indexOf('\n', caret);
  const at = newline < 0 ? value.length : newline;
  const line = value.slice(start, at);
  const indent = line.match(/^[ \t]*/)[0];
  const prefix = line.trim() ? '\n' + indent : '';
  const statement = "DBMS_OUTPUT.PUT_LINE('');";
  const text = prefix + statement;
  field.setSelectionRange(at, at);
  // Native insertion keeps the edit in the textarea's undo history.
  if (!document.execCommand?.('insertText', false, text)) {
    field.setRangeText(text, at, at, 'end');
    emit('update:modelValue', field.value);
  }
  const inside = at + text.indexOf("'") + 1;
  field.setSelectionRange(inside, inside);
  cursor();
}
function keydown(event) {
  if (
    event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === 'd'
  ) {
    event.preventDefault();
    event.stopPropagation();
    if (!props.disabled && !event.repeat && !event.isComposing)
      insertOutputLine();
    return;
  }
  const action =
    (event.ctrlKey || event.metaKey) && event.key === 'Enter'
      ? 'run'
      : !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.shiftKey &&
          event.key === 'F8'
        ? 'run-current'
        : !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !event.shiftKey &&
            event.key === 'F9'
          ? 'run-script'
          : null;
  if (action) {
    event.preventDefault();
    event.stopPropagation();
    if (!props.disabled && !event.repeat && !event.isComposing) emit(action);
    return;
  }
  if (!props.disabled && event.key === 'Tab') {
    event.preventDefault();
    const element = input.value,
      start = element.selectionStart,
      end = element.selectionEnd;
    emit(
      'update:modelValue',
      props.modelValue.slice(0, start) + '  ' + props.modelValue.slice(end),
    );
    nextTick(() => {
      element.selectionStart = element.selectionEnd = start + 2;
      cursor();
    });
  }
}
watch([() => props.modelValue, syntaxTheme, () => props.showLineNumbers], () =>
  nextTick(() => {
    if (input.value) {
      sync();
      cursor();
    }
  }),
);
defineExpose({
  saveSelection,
  getSelection: () =>
    input.value?.value.slice(
      input.value.selectionStart,
      input.value.selectionEnd,
    ) || '',
  getCursor: () => input.value?.selectionStart || 0,
  focus: () => input.value?.focus(),
});
</script>
<template>
  <div class="editor-body">
    <div
      ref="gutter"
      class="editor-gutter"
      :class="{ 'line-numbers': showLineNumbers }"
    >
      <div
        v-for="n in lines"
        :key="n"
      >
        <button
          v-if="n <= sqlLines"
          class="breakpoint"
          :class="{ paused: pausedLine === n }"
          :aria-pressed="breakpoints.has(n)"
          :aria-label="t('editor.breakpoint', { line: n })"
          :title="t('editor.breakpoint', { line: n })"
          tabindex="-1"
          @mousedown.prevent
          @click="emit('toggle-breakpoint', n)"
        ></button>
        <span
          v-if="showLineNumbers"
          aria-hidden="true"
          >{{ n }}</span
        >
        <span
          v-if="marks[n]"
          class="statement-mark"
          :class="marks[n].error ? 'failed' : 'succeeded'"
          role="img"
          :aria-label="
            t(marks[n].error ? 'editor.failed' : 'editor.succeeded', {
              line: n,
            })
          "
          :title="
            marks[n].error
              ? messageText(marks[n].error)
              : t('results.completed')
          "
        ></span>
      </div>
    </div>
    <div class="code-container">
      <pre
        ref="highlight"
        class="code-highlight"
        :style="{ '--sql-row': position.line - 1 }"
        aria-hidden="true"
        v-html="html"
      ></pre>
      <textarea
        ref="input"
        :value="modelValue"
        class="code-input"
        :aria-label="t('editor.title')"
        aria-keyshortcuts="Control+Enter Meta+Enter Control+D F8 F9"
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        autocorrect="off"
        :readonly="disabled"
        @input="
          emit('update:modelValue', $event.target.value);
          cursor();
        "
        @scroll="sync"
        @keydown="keydown"
        @click="cursor"
        @keyup="cursor"
        @select="cursor"
        @selectionchange="cursor"
      ></textarea>
    </div>
    <div class="editor-cursor">
      {{ t('editor.position', { line: position.line, column: position.column })
      }}<span>UTF-8</span><span>SQL</span>
    </div>
  </div>
</template>
