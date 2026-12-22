<script setup>
import { t } from '../preferences';
import { computed, ref, watch, nextTick } from 'vue';
const props = defineProps({ modelValue:String, disabled:Boolean });
const emit = defineEmits(['update:modelValue','run','run-current','run-script']);
const input = ref(null), highlight = ref(null), gutter = ref(null), position = ref({ line:1, column:1 });
const lines = computed(() => Math.max((props.modelValue || '').split('\n').length, 9));
const keywords = new Set('SELECT FROM WHERE JOIN LEFT RIGHT INNER OUTER FULL ON AS AND OR NOT NULL IS IN LIKE BETWEEN ORDER BY GROUP HAVING LIMIT OFFSET INSERT INTO VALUES UPDATE SET DELETE CREATE ALTER DROP TABLE VIEW INDEX TRIGGER BEGIN END DECLARE REPLACE PROCEDURE FUNCTION PACKAGE WITH DISTINCT ASC DESC UNION ALL CASE WHEN THEN ELSE EXISTS TRUE FALSE RETURNING FETCH FIRST ROWS ONLY COMMIT ROLLBACK'.split(' '));
const functions = new Set('COUNT SUM AVG MIN MAX COALESCE ROUND UPPER LOWER NOW CAST CONCAT LENGTH CURRENT_TIMESTAMP'.split(' '));
const html = computed(() => {
  const text = props.modelValue || '';
  const tokens = text.match(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|\b[A-Za-z_][\w$]*\b|\b\d+(?:\.\d+)?\b|[\s\S]/g) || [];
  return tokens.map(token => {
    const safe = token.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    let style = '';
    if (token.startsWith('--') || token.startsWith('/*')) style='comment';
    else if (token.startsWith("'") || token.startsWith('"')) style='string';
    else if (keywords.has(token.toUpperCase())) style='keyword';
    else if (functions.has(token.toUpperCase())) style='function';
    else if (/^\d/.test(token)) style='number';
    return style ? `<span class="syntax-${style}">${safe}</span>` : safe;
  }).join('') + '\n';
});
function sync() { highlight.value.scrollTop = input.value.scrollTop; highlight.value.scrollLeft = input.value.scrollLeft; gutter.value.scrollTop = input.value.scrollTop; }
function cursor() { const part = input.value.value.slice(0,input.value.selectionStart).split('\n'); position.value = { line:part.length, column:part.at(-1).length+1 }; }
function keydown(event) {
  const action=(event.ctrlKey||event.metaKey)&&event.key==='Enter' ? 'run'
    : !event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&event.key==='F8' ? 'run-current'
    : !event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&event.key==='F9' ? 'run-script' : null;
  if(action) { event.preventDefault();event.stopPropagation();if(!props.disabled&&!event.repeat&&!event.isComposing)emit(action);return; }
  if (event.key === 'Tab') {
    event.preventDefault();
    const element = input.value, start = element.selectionStart, end = element.selectionEnd;
    emit('update:modelValue', props.modelValue.slice(0,start)+'  '+props.modelValue.slice(end));
    nextTick(() => { element.selectionStart=element.selectionEnd=start+2; cursor(); });
  }
}
watch(() => props.modelValue, () => nextTick(() => { if (input.value) { sync(); cursor(); } }));
defineExpose({
  getSelection:() => input.value?.value.slice(input.value.selectionStart,input.value.selectionEnd) || '',
  getCursor:() => input.value?.selectionStart || 0,
  focus:() => input.value?.focus(),
});
</script>
<template>
  <div class="editor-body">
    <div ref="gutter" class="line-numbers" aria-hidden="true"><div v-for="n in lines" :key="n">{{ n }}</div></div>
    <div class="code-container"><pre ref="highlight" class="code-highlight" aria-hidden="true" v-html="html"></pre><textarea ref="input" :value="modelValue" class="code-input" :aria-label="t('editor.title')" aria-keyshortcuts="Control+Enter Meta+Enter F8 F9" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" :readonly="disabled" @input="emit('update:modelValue', $event.target.value); cursor()" @scroll="sync" @keydown="keydown" @click="cursor" @keyup="cursor" @select="cursor"></textarea></div>
    <div class="editor-cursor">{{ t('editor.position', { line:position.line,column:position.column }) }}<span>UTF-8</span><span>SQL</span></div>
  </div>
</template>
