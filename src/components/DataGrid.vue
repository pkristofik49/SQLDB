<script setup>
import { ref, computed, watch } from 'vue';
import Icon from './AppIcon.vue';
import { cellText, toCsv } from '../utils';
const props = defineProps({ result:Object, loading:Boolean });
const search = ref(''), page = ref(1), pageSize = ref(50), sortIndex = ref(-1), direction = ref(1);
const filtered = computed(() => {
  let rows = props.result?.rows || [];
  if (search.value) { const term=search.value.toLocaleLowerCase('cs'); rows=rows.filter(row => row.some(c => cellText(c).toLocaleLowerCase('cs').includes(term))); }
  if (sortIndex.value >= 0) rows=[...rows].sort((a,b) => {
    const av=a[sortIndex.value], bv=b[sortIndex.value];
    if (av===bv) return 0;
    if (av==null) return -direction.value;
    if (bv==null) return direction.value;
    return direction.value * (typeof av==='number' && typeof bv==='number' ? av-bv : cellText(av).localeCompare(cellText(bv),'cs',{numeric:true}));
  });
  return rows;
});
const pages = computed(() => Math.max(1,Math.ceil(filtered.value.length/pageSize.value)));
const visible = computed(() => filtered.value.slice((page.value-1)*pageSize.value,page.value*pageSize.value));
watch([search,pageSize,() => props.result], () => { page.value=1; });
watch(() => props.result, () => { sortIndex.value=-1; search.value=''; });
function sort(index) { if (sortIndex.value===index) direction.value*=-1; else { sortIndex.value=index; direction.value=1; } }
function exportCsv() {
  const url=URL.createObjectURL(new Blob([toCsv(props.result.columns,filtered.value)],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a'); link.href=url; link.download=`sqldb-vysledky-${new Date().toISOString().slice(0,10)}.csv`; link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}
</script>
<template>
  <div class="data-grid">
    <div v-if="result?.columns?.length" class="grid-toolbar"><div class="result-info"><span class="live-dot"></span><strong>{{ result.rows.length.toLocaleString('cs') }}</strong> řádků<span class="toolbar-divider"></span><Icon name="Clock3" :size="13" />{{ result.duration }} ms<span v-if="result.truncated" class="limit-badge">Dosažen limit</span></div><div class="grid-actions"><label class="table-search"><Icon name="Search" :size="14" /><input v-model="search" placeholder="Filtrovat výsledky…" aria-label="Filtrovat výsledky" /><kbd>/</kbd></label><button class="button subtle compact" @click="exportCsv"><Icon name="ArrowDownToLine" :size="14" />CSV</button></div></div>
    <div v-if="result?.columns?.length" class="table-scroll" :aria-busy="loading">
      <table class="result-table"><thead><tr><th class="row-index">#</th><th v-for="(column,index) in result.columns" :key="index" :aria-sort="sortIndex===index ? (direction===1 ? 'ascending' : 'descending') : 'none'"><button @click="sort(index)"><span class="column-type">{{ /int|number|real|numeric|decimal|^2[013]$|^1700$/i.test(column.type) ? '#' : 'Aa' }}</span>{{ column.name }}<Icon name="ArrowUpDown" :size="12" :class="{ sorted:sortIndex===index }" /></button></th></tr></thead><tbody><tr v-for="(row,rowIndex) in visible" :key="rowIndex"><td class="row-index">{{ (page-1)*pageSize+rowIndex+1 }}</td><td v-for="(value,index) in row" :key="index" :class="{ 'null-cell':value==null, 'numeric-cell':typeof value==='number', 'status-cell': ['completed','pending','processing','cancelled'].includes(value) }" :title="cellText(value)"><span v-if="['completed','pending','processing','cancelled'].includes(value)" :class="['status-tag',value]"><span></span>{{ value }}</span><template v-else>{{ cellText(value) }}</template></td></tr><tr v-if="!visible.length"><td :colspan="result.columns.length+1" class="empty-table">{{ search ? 'Žádné řádky neodpovídají filtru.' : 'Dotaz nevrátil žádné řádky.' }}</td></tr></tbody></table>
    </div>
    <div v-else-if="result" class="result-empty"><span class="success-symbol"><Icon name="CircleCheck" :size="28" /></span><h3>Příkaz byl úspěšně proveden</h3><p>Ovlivněné řádky: {{ result.rowCount }} <span class="dot-separator">·</span> {{ result.duration }} ms</p></div>
    <div v-else class="result-empty"><Icon :name="loading ? 'LoaderCircle' : 'Table2'" :size="32" :class="{ spinning:loading }" /><h3>{{ loading ? 'Načítání výsledků…' : 'Tady se objeví vaše data' }}</h3><p>{{ loading ? 'Dotaz se provádí v databázi.' : 'Spusťte SQL dotaz nebo otevřete tabulku v průzkumníku.' }}</p><kbd v-if="!loading">Ctrl + Enter</kbd></div>
    <footer v-if="result?.columns?.length" class="grid-footer"><span>{{ filtered.length ? (page-1)*pageSize+1 : 0 }}–{{ Math.min(page*pageSize,filtered.length) }} z {{ filtered.length.toLocaleString('cs') }} řádků<span v-if="result.truncated" class="muted"> · další řádky nejsou načteny</span></span><div class="pagination"><label>Řádků na stránku <select v-model.number="pageSize" aria-label="Řádků na stránku"><option :value="25">25</option><option :value="50">50</option><option :value="100">100</option></select></label><span class="toolbar-divider"></span><button class="icon-button" :disabled="page===1" aria-label="První stránka" @click="page=1"><Icon name="ChevronsLeft" :size="15" /></button><button class="icon-button" :disabled="page===1" aria-label="Předchozí stránka" @click="page--"><Icon name="ChevronLeft" :size="15" /></button><span>{{ page }} / {{ pages }}</span><button class="icon-button" :disabled="page===pages" aria-label="Další stránka" @click="page++"><Icon name="ChevronRight" :size="15" /></button><button class="icon-button" :disabled="page===pages" aria-label="Poslední stránka" @click="page=pages"><Icon name="ChevronsRight" :size="15" /></button></div></footer>
  </div>
</template>
