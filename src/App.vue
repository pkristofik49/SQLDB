<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import Icon from './components/AppIcon.vue';
import ConnectionModal from './components/ConnectionModal.vue';
import SqlEditor from './components/SqlEditor.vue';
import DataGrid from './components/DataGrid.vue';
import { api } from './api';
import { tableQuery } from './utils';

const connections=ref([]), active=ref(null), sessionId=ref(''), objects=ref([]), history=ref([]);
const initializing=ref(true), connecting=ref(''), busy=ref(false), exploring=ref(false), error=ref(''), toast=ref('');
const modalOpen=ref(false), editProfile=ref(null), passwordDialog=ref(null), password=ref(''), pendingConnection=ref(null), passwordError=ref('');
const sidebarOpen=ref(window.innerWidth>680), sideMode=ref('explorer'), objectSearch=ref(''), closedGroups=ref(new Set()), closedSchemas=ref(new Set());
const resultView=ref('results'), historySearch=ref(''), showHistory=ref(false), selectedObject=ref(null), objectDetails=ref(null), objectView=ref('structure');
const editor=ref(null), rowLimit=ref(1000), installPrompt=ref(null), updateReady=ref(false), online=ref(navigator.onLine), helpDialog=ref(null);
let toastTimer;
const defaultSql = `-- Prostor pro vaše nápady. Začněte dotazem.\nSELECT\n    id,\n    name,\n    email,\n    city,\n    created_at\nFROM customers\nORDER BY id;`;
let initialTabs;
try { initialTabs=JSON.parse(localStorage.getItem('sqldb-tabs')); } catch {}
const tabs=ref(Array.isArray(initialTabs) && initialTabs.length && initialTabs.length<=20 ? initialTabs.filter(t => typeof t.sql==='string').map((t,i) => ({ id:i+1,name:`Dotaz ${i+1}`,sql:t.sql.slice(0,200000),result:null,error:'' })) : [{id:1,name:'Dotaz 1',sql:defaultSql,result:null,error:''}]);
if (!tabs.value.length) tabs.value=[{id:1,name:'Dotaz 1',sql:defaultSql,result:null,error:''}];
const currentTabId=ref(tabs.value[0].id);
const tab=computed(() => tabs.value.find(t => t.id===currentTabId.value) || tabs.value[0]);
watch(() => tabs.value.map(t => ({sql:t.sql})), value => { try { localStorage.setItem('sqldb-tabs',JSON.stringify(value)); } catch {} },{deep:true});
const dbName = type => ({sqlite:'SQLite',postgres:'PostgreSQL',oracle:'Oracle'}[type] || type);
const dbLetter = type => ({sqlite:'S',postgres:'P',oracle:'O'}[type] || 'D');
const groupNames = { TABLE:'Tabulky', VIEW:'Pohledy', 'MATERIALIZED VIEW':'Materializované pohledy', INDEX:'Indexy', TRIGGER:'Triggery', FUNCTION:'Funkce', PROCEDURE:'Procedury', PACKAGE:'Balíčky', 'PACKAGE BODY':'Těla balíčků', SEQUENCE:'Sekvence', TYPE:'Typy' };
const objectIcon = type => ({ TABLE:'Table2', VIEW:'Eye', 'MATERIALIZED VIEW':'Eye', INDEX:'KeyRound', TRIGGER:'Zap', FUNCTION:'Braces', PROCEDURE:'Code2', PACKAGE:'Layers','PACKAGE BODY':'Layers',SEQUENCE:'ListTree',TYPE:'Braces' }[type] || 'FileCode2');
const tree=computed(() => {
  const schemas=new Map();
  for (const object of objects.value.filter(o => !objectSearch.value || `${o.schema}.${o.name} ${groupNames[o.type]}`.toLocaleLowerCase('cs').includes(objectSearch.value.toLocaleLowerCase('cs')))) {
    if (!schemas.has(object.schema)) schemas.set(object.schema,new Map());
    const groups=schemas.get(object.schema);
    if (!groups.has(object.type)) groups.set(object.type,[]);
    groups.get(object.type).push(object);
  }
  return [...schemas].map(([name,groups]) => ({ name,groups:[...groups].sort(([a],[b]) => Object.keys(groupNames).indexOf(a)-Object.keys(groupNames).indexOf(b)).map(([type,items]) => ({type,items})) }));
});
const filteredHistory=computed(() => history.value.filter(item => `${item.sql} ${item.connectionName} ${item.error||''}`.toLocaleLowerCase('cs').includes(historySearch.value.toLocaleLowerCase('cs'))));
const canReadObject=computed(() => ['TABLE','VIEW','MATERIALIZED VIEW'].includes(selectedObject.value?.type));
function notify(message) { toast.value=message; clearTimeout(toastTimer); toastTimer=setTimeout(() => toast.value='',3500); }
function toggleGroup(key) { const next=new Set(closedGroups.value); next.has(key) ? next.delete(key) : next.add(key); closedGroups.value=next; }
function toggleSchema(key) { const next=new Set(closedSchemas.value); next.has(key) ? next.delete(key) : next.add(key); closedSchemas.value=next; }
function newConnection(profile=null) { editProfile.value=profile; modalOpen.value=true; }
async function saved(profile) {
  modalOpen.value=false;
  connections.value=await api('/connections');
  if (active.value?.id===profile.id) { sessionId.value=''; active.value=null; objects.value=[]; selectedObject.value=null; }
  notify('Připojení bylo uloženo.');
}
async function removeConnection(profile) {
  if (!confirm(`Odstranit připojení „${profile.name}“? Databáze zůstane zachována.`)) return;
  try { await api(`/connections/${profile.id}`,{method:'DELETE'}); connections.value=connections.value.filter(c => c.id!==profile.id); if (active.value?.id===profile.id) { active.value=null; sessionId.value=''; objects.value=[]; selectedObject.value=null; } notify('Připojení bylo odstraněno.'); }
  catch(e) { error.value=e.message; }
}
function requestConnect(profile) {
  if (connecting.value || busy.value || exploring.value) return;
  if (active.value?.id===profile.id && sessionId.value) { sideMode.value='explorer'; return; }
  if (profile.type==='sqlite') return connect(profile);
  pendingConnection.value=profile; password.value=''; passwordError.value='';
  nextTick(() => passwordDialog.value.showModal());
}
async function connect(profile, secret='') {
  connecting.value=profile.id; error.value='';
  try {
    const data=await api(`/connections/${profile.id}/connect`,{method:'POST',body:{password:secret}});
    if (sessionId.value) await api(`/sessions/${sessionId.value}`,{method:'DELETE'}).catch(() => {});
    sessionId.value=data.sessionId; active.value=data.profile;
    tabs.value.forEach(t => { t.result=null; t.error=''; });
    selectedObject.value=null; objects.value=[]; closedGroups.value=new Set(); closedSchemas.value=new Set(); sideMode.value='explorer';
    if (passwordDialog.value?.open) passwordDialog.value.close();
    pendingConnection.value=null; password.value='';
    await refreshObjects();
    notify(`Připojeno k ${profile.name}`);
  } catch(e) { if (pendingConnection.value) passwordError.value=e.message; else error.value=e.message; }
  finally { connecting.value=''; }
}
async function disconnect() {
  if (sessionId.value) await api(`/sessions/${sessionId.value}`,{method:'DELETE'}).catch(() => {});
  active.value=null; sessionId.value=''; objects.value=[]; selectedObject.value=null; notify('Připojení bylo ukončeno.');
}
async function refreshObjects() {
  if (!sessionId.value || busy.value || exploring.value) return;
  exploring.value=true;
  try { objects.value=await api(`/sessions/${sessionId.value}/objects`); }
  catch(e) { handleError(e); }
  finally { exploring.value=false; }
}
function handleError(e) { error.value=e.message; if (e.status===410) { sessionId.value=''; objects.value=[]; } }
function newTab(sql='') {
  if (busy.value) return;
  if (tabs.value.length>=20) return notify('Lze otevřít nejvýše 20 dotazů.');
  const id=Math.max(...tabs.value.map(t => t.id))+1;
  tabs.value.push({id,name:`Dotaz ${id}`,sql,result:null,error:''}); currentTabId.value=id; selectedObject.value=null; showHistory.value=false;
  nextTick(() => editor.value?.focus());
}
function closeTab(id) {
  if (busy.value) return;
  const index=tabs.value.findIndex(t => t.id===id);
  if (tabs.value[index].sql.trim() && !confirm('Zavřít dotaz? Jeho obsah bude odstraněn z pracovního prostoru.')) return;
  if (tabs.value.length===1) { tabs.value[0].sql=''; tabs.value[0].result=null; tabs.value[0].error=''; return; }
  tabs.value.splice(index,1); if (currentTabId.value===id) currentTabId.value=tabs.value[Math.max(0,index-1)].id;
}
async function refreshHistory() { try { history.value=await api('/history'); } catch(e) { handleError(e); } }
async function run(sqlOverride) {
  if (busy.value || exploring.value || connecting.value) return;
  if (!sessionId.value) return notify('Nejprve se připojte k databázi.');
  const sql=typeof sqlOverride==='string' ? sqlOverride : (editor.value?.getSelection() || tab.value.sql);
  if (!sql.trim()) return notify('Zadejte SQL příkaz.');
  const target=tab.value;
  busy.value=true; target.error=''; target.result=null; error.value=''; resultView.value='results'; selectedObject.value=null;
  try { target.result=await api(`/sessions/${sessionId.value}/query`,{method:'POST',body:{sql,limit:rowLimit.value}}); }
  catch(e) { target.error=e.message; if (e.status===410) sessionId.value=''; }
  finally { busy.value=false; await refreshHistory(); }
}
async function cancelQuery() { await disconnect(); busy.value=false; notify('Připojení ukončeno. Stav případného zápisu ověřte v databázi.'); }
async function openObject(object) {
  if (busy.value || exploring.value || connecting.value) return;
  selectedObject.value=object; objectDetails.value=null; objectView.value='structure'; showHistory.value=false; exploring.value=true; error.value='';
  try {
    objectDetails.value=await api(`/sessions/${sessionId.value}/details`,{method:'POST',body:object});
    objectView.value=objectDetails.value.columns.length ? 'structure' : 'definition';
  }
  catch(e) { handleError(e); }
  finally { exploring.value=false; }
}
async function previewObject(object=selectedObject.value) {
  if (!object || !['TABLE','VIEW','MATERIALIZED VIEW'].includes(object.type) || busy.value || exploring.value) return;
  newTab(tableQuery(object)); await nextTick(); await run(tab.value.sql);
}
function reuseHistory(item) { showHistory.value=false; selectedObject.value=null; newTab(item.sql); if (active.value?.id!==item.connectionId) notify('Dotaz byl otevřen. Před spuštěním vyberte odpovídající připojení.'); }
async function clearHistory() { if (!confirm('Vymazat celou historii SQL příkazů?')) return; try { await api('/history',{method:'DELETE'}); history.value=[]; notify('Historie byla vymazána.'); } catch(e) { handleError(e); } }
async function copyDefinition() { try { await navigator.clipboard.writeText(objectDetails.value.definition); notify('Definice byla zkopírována.'); } catch { notify('Kopírování není dostupné. Text můžete označit ručně.'); } }
function installEvent(e) { e.preventDefault(); installPrompt.value=e; }
async function install() { if (installPrompt.value) { await installPrompt.value.prompt(); installPrompt.value=null; } else helpDialog.value.showModal(); }
function connectivity() { online.value=navigator.onLine; }
function updateEvent() { updateReady.value=true; }
function globalKey(e) { if ((e.ctrlKey || e.metaKey) && e.key==='Enter' && document.activeElement?.tagName!=='TEXTAREA') { e.preventDefault(); if (!selectedObject.value && !showHistory.value) run(); } }
onMounted(async () => {
  window.addEventListener('beforeinstallprompt',installEvent); window.addEventListener('online',connectivity); window.addEventListener('offline',connectivity); window.addEventListener('sqldb-update',updateEvent); window.addEventListener('keydown',globalKey);
  try {
    [connections.value,history.value]=await Promise.all([api('/connections'),api('/history')]);
    const demo=connections.value.find(c => c.id==='demo-sqlite');
    if (demo) { await connect(demo); if (tab.value.sql===defaultSql) await run(); }
  } catch(e) { handleError(e); }
  finally { initializing.value=false; }
});
onBeforeUnmount(() => { clearTimeout(toastTimer); window.removeEventListener('beforeinstallprompt',installEvent); window.removeEventListener('online',connectivity); window.removeEventListener('offline',connectivity); window.removeEventListener('sqldb-update',updateEvent); window.removeEventListener('keydown',globalKey); });
</script>

<template>
  <div class="app-shell">
    <nav class="activity-bar" aria-label="Hlavní navigace"><a class="brand-symbol" href="/" aria-label="SQLDB úvod"><Icon name="Database" :size="24" /></a><div class="activity-main"><button :class="['activity-button',{active:sideMode==='explorer' && !showHistory}]" title="Databázový průzkumník" aria-label="Databázový průzkumník" @click="sideMode='explorer';sidebarOpen=true;showHistory=false"><Icon name="Layers" :size="21" /></button><button :class="['activity-button',{active:sideMode==='connections' && !showHistory}]" title="Připojení" aria-label="Správa připojení" @click="sideMode='connections';sidebarOpen=true;showHistory=false"><Icon name="Plug" :size="21" /></button><button :class="['activity-button',{active:showHistory}]" title="Historie SQL" aria-label="Historie SQL" @click="showHistory=!showHistory"><Icon name="History" :size="21" /></button></div><div class="activity-bottom"><button class="activity-button" title="Instalovat aplikaci" aria-label="Instalovat aplikaci" @click="install"><Icon name="ArrowDownToLine" :size="20" /><span v-if="installPrompt" class="notification-dot"></span></button><button class="activity-button" title="Nápověda" aria-label="Nápověda" @click="helpDialog.showModal()"><Icon name="BookOpen" :size="20" /></button><div class="user-avatar" title="Lokální pracovní prostor">L<span></span></div></div></nav>

    <aside v-show="sidebarOpen" class="sidebar">
      <header class="sidebar-brand"><span>SQL<span>DB</span><sup>WORKSPACE</sup></span><button class="icon-button" title="Skrýt postranní panel" aria-label="Skrýt postranní panel" @click="sidebarOpen=false"><Icon name="PanelLeftClose" :size="17" /></button></header>
      <div class="sidebar-section-heading"><span>PŘIPOJENÍ</span><span class="small-count">{{ connections.length }}</span><button class="icon-button" title="Nové připojení" aria-label="Nové připojení" :disabled="busy || !!connecting" @click="newConnection()"><Icon name="Plus" :size="16" /></button></div>
      <div class="connection-list"><div v-for="connection in connections" :key="connection.id" :class="['connection-item',{selected:active?.id===connection.id && sessionId}]">
        <button class="connection-select" :disabled="busy || exploring || !!connecting" @click="requestConnect(connection)"><span :class="['connection-icon',connection.type]">{{ dbLetter(connection.type) }}</span><span class="connection-label"><strong>{{ connection.name }}</strong><small>{{ dbName(connection.type) }}<span v-if="connection.host"> · {{ connection.host }}</span><span v-else> · lokální databáze</span></small></span><Icon v-if="connecting===connection.id" name="LoaderCircle" :size="14" class="spinning" /><span v-else-if="active?.id===connection.id && sessionId" class="live-dot"></span></button>
        <div v-if="sideMode==='connections'" class="connection-item-actions"><button class="icon-button" :disabled="busy || !!connecting" :aria-label="`Upravit ${connection.name}`" @click="newConnection(connection)"><Icon name="Pencil" :size="13" /></button><button class="icon-button danger-hover" :disabled="busy || !!connecting" :aria-label="`Odstranit ${connection.name}`" @click="removeConnection(connection)"><Icon name="Trash2" :size="13" /></button></div>
      </div></div>
      <button class="add-connection" :disabled="busy || !!connecting" @click="newConnection()"><Icon name="Plus" :size="15" />Přidat připojení<span>↗</span></button>

      <template v-if="sideMode==='explorer'"><div class="sidebar-separator"></div><div class="sidebar-section-heading explorer-heading"><span>PRŮZKUMNÍK DATABÁZE</span><button class="icon-button" title="Obnovit objekty" aria-label="Obnovit objekty" :disabled="!sessionId || exploring || busy" @click="refreshObjects"><Icon name="RefreshCw" :size="14" :class="{spinning:exploring}" /></button></div><label class="explorer-search"><Icon name="Search" :size="14" /><input v-model="objectSearch" placeholder="Hledat objekt…" aria-label="Hledat databázový objekt" /><kbd>⌕</kbd></label>
      <div class="database-tree"><template v-if="sessionId"><div v-for="schema in tree" :key="schema.name" class="schema-group"><button class="schema-heading" :aria-expanded="!closedSchemas.has(schema.name)" @click="toggleSchema(schema.name)"><Icon :name="closedSchemas.has(schema.name) ? 'ChevronRight' : 'ChevronDown'" :size="13" /><Icon name="Database" :size="14" /><strong>{{ schema.name }}</strong><span>SCHEMA</span></button><div v-if="!closedSchemas.has(schema.name)"><div v-for="group in schema.groups" :key="group.type" class="object-group"><button class="object-group-heading" :aria-expanded="!closedGroups.has(`${schema.name}:${group.type}`)" @click="toggleGroup(`${schema.name}:${group.type}`)"><Icon :name="closedGroups.has(`${schema.name}:${group.type}`) ? 'ChevronRight' : 'ChevronDown'" :size="12" /><Icon :name="objectIcon(group.type)" :size="14" /><span>{{ groupNames[group.type] || group.type }}</span><small>{{ group.items.length }}</small></button><div v-if="!closedGroups.has(`${schema.name}:${group.type}`)" class="object-items"><button v-for="object in group.items" :key="object.name" :class="['object-item',{selected:selectedObject?.schema===object.schema && selectedObject?.name===object.name && selectedObject?.type===object.type}]" :title="`${object.schema}.${object.name}`" :disabled="busy || exploring || !!connecting" @click="openObject(object)"><Icon :name="objectIcon(object.type)" :size="13" /><span>{{ object.name }}</span><Icon name="ChevronRight" :size="11" class="object-arrow" /></button></div></div></div></div><div v-if="!tree.length && !exploring" class="sidebar-empty">{{ objectSearch ? 'Žádný objekt neodpovídá hledání.' : 'Databáze neobsahuje dostupné objekty.' }}</div></template><div v-else class="sidebar-empty"><Icon name="Unplug" :size="24" /><p>Připojte databázi a prozkoumejte její strukturu.</p></div></div></template>
      <div v-else class="connection-guide"><Icon name="Plug" :size="25" /><h3>Všechny databáze.<br />Jeden workspace.</h3><p>Uložte si připojení k Oracle, PostgreSQL nebo SQLite a přepínejte mezi nimi jedním kliknutím.</p><span><Icon name="KeyRound" :size="13" /> Hesla zůstávají jen v paměti.</span></div>
      <div class="sidebar-bottom"><span class="local-dot"></span><span>Lokální pracovní prostor</span><span class="version">v1.0</span></div>
    </aside>

    <main class="main-workspace">
      <header class="topbar"><div class="breadcrumbs"><button v-if="!sidebarOpen" class="icon-button" aria-label="Zobrazit postranní panel" @click="sidebarOpen=true"><Icon name="PanelLeftOpen" :size="17" /></button><Icon name="FolderOpen" :size="15" /><span>Workspace</span><span class="breadcrumb-slash">/</span><strong>{{ showHistory ? 'Historie SQL' : selectedObject ? selectedObject.name : 'SQL editor' }}</strong></div><div class="topbar-right"><span v-if="!online" class="offline-tag"><Icon name="WifiOff" :size="13" />Offline</span><button class="button subtle compact install-button" @click="install"><Icon name="ArrowDownToLine" :size="14" />Instalovat aplikaci</button><span class="topbar-divider"></span><span class="workspace-label"><span class="live-dot"></span>Osobní workspace</span></div></header>
      <div v-if="updateReady" class="update-banner"><span>Je dostupná nová verze aplikace. Zavřete všechna okna SQLDB a znovu ji otevřete.</span><button class="icon-button" aria-label="Zavřít oznámení" @click="updateReady=false"><Icon name="X" :size="14" /></button></div>
      <div v-if="!online" class="offline-banner"><Icon name="WifiOff" :size="16" />Jste offline. Rozepsané dotazy zůstávají uložené; databáze vyžadují dostupný server.</div>
      <div v-if="error" class="global-error" role="alert"><Icon name="CircleAlert" :size="17" /><span>{{ error }}</span><button class="button subtle compact" @click="error=''; !active ? connections.length && requestConnect(connections[0]) : refreshObjects()">Zkusit znovu</button><button class="icon-button" aria-label="Zavřít chybu" @click="error=''"><Icon name="X" :size="14" /></button></div>

      <section v-if="showHistory" class="history-page"><div class="page-heading"><div><div class="eyebrow">VÁŠ PRACOVNÍ PROSTOR</div><h1>Historie SQL<span class="heading-dot">.</span></h1><p>Každý dotaz má svůj příběh. Tady najdete ten váš.</p></div><button class="button secondary" :disabled="!history.length || busy" @click="clearHistory"><Icon name="Trash2" :size="15" />Vymazat historii</button></div><div class="history-toolbar"><label class="explorer-search"><Icon name="Search" :size="15" /><input v-model="historySearch" placeholder="Hledat v dotazech a připojeních…" aria-label="Hledat v historii" /></label><span>{{ filteredHistory.length }} záznamů · posledních nejvýše 500</span></div><div class="history-list"><article v-for="item in filteredHistory" :key="item.id" class="history-entry"><Icon :name="item.status==='success' ? 'CircleCheck' : 'CircleAlert'" :class="item.status" :size="17" /><div><div class="history-entry-meta"><strong>{{ item.connectionName }}</strong><span>{{ new Date(item.createdAt).toLocaleString('cs') }}</span><span>{{ item.duration }} ms</span><span v-if="item.status==='success'">{{ item.rowCount }} řádků</span></div><pre>{{ item.sql }}</pre><p v-if="item.error" class="error-text">{{ item.error }}</p></div><button class="button subtle compact" :disabled="busy" @click="reuseHistory(item)">Otevřít v editoru<Icon name="ArrowUpRight" :size="14" /></button></article><div v-if="!filteredHistory.length" class="result-empty"><Icon name="History" :size="32" /><h3>{{ historySearch ? 'Žádné odpovídající dotazy' : 'Váš první dotaz čeká' }}</h3><p>{{ historySearch ? 'Zkuste jiný hledaný výraz.' : 'Provedené příkazy se tady automaticky uloží.' }}</p></div></div></section>

      <template v-else>
        <div class="page-heading workspace-heading"><div><div class="eyebrow"><span></span>DATABÁZE POD KONTROLOU</div><h1>{{ selectedObject ? selectedObject.name : 'SQL editor' }}<span class="heading-dot">.</span></h1><p>{{ selectedObject ? `${selectedObject.schema} / ${groupNames[selectedObject.type] || selectedObject.type}` : 'Od nápadu k datům. Jedním dotazem.' }}</p></div><div v-if="active" class="active-connection-badge"><span :class="['connection-icon',active.type]">{{ dbLetter(active.type) }}</span><div><strong>{{ active.name }}</strong><small><span :class="sessionId ? 'live-dot' : 'disconnected-dot'"></span>{{ connecting ? 'Připojování…' : sessionId ? 'Připojeno' : 'Odpojeno' }}<span>·</span>{{ dbName(active.type) }}</small></div><button class="icon-button" :disabled="busy || exploring || !!connecting" :aria-label="sessionId ? 'Odpojit databázi' : 'Znovu připojit databázi'" :title="sessionId ? 'Odpojit' : 'Znovu připojit'" @click="sessionId ? disconnect() : requestConnect(active)"><Icon :name="sessionId ? 'Unplug' : 'Plug'" :size="16" /></button></div><button v-else class="button secondary" :disabled="!!connecting" @click="sideMode='connections';sidebarOpen=true"><Icon :name="connecting ? 'LoaderCircle' : 'Plug'" :class="{spinning:!!connecting}" :size="16" />{{ connecting ? 'Připojování…' : 'Vybrat připojení' }}</button></div>

        <section v-if="selectedObject" class="object-panel panel"><header class="panel-tabs"><button :class="{active:objectView==='structure'}" @click="objectView='structure'"><Icon name="Columns3" :size="15" />Struktura<span v-if="objectDetails">{{ objectDetails.columns.length }}</span></button><button :class="{active:objectView==='definition'}" @click="objectView='definition'"><Icon name="Code2" :size="15" />Definice</button><div class="spacer"></div><button v-if="canReadObject" class="button primary compact" :disabled="exploring || busy" @click="previewObject()"><Icon name="Table2" :size="14" />Zobrazit data</button><button class="icon-button" aria-label="Zavřít objekt" @click="selectedObject=null"><Icon name="X" :size="15" /></button></header><div v-if="exploring" class="result-empty"><Icon name="LoaderCircle" class="spinning" :size="28" /><p>Načítání struktury…</p></div><div v-else-if="objectView==='structure' && objectDetails?.columns.length" class="table-scroll"><table class="result-table structure-table"><thead><tr><th>Sloupec</th><th>Datový typ</th><th>Povoleno NULL</th><th>Výchozí hodnota</th></tr></thead><tbody><tr v-for="column in objectDetails.columns" :key="column.name"><td><Icon v-if="column.primaryKey" name="KeyRound" :size="13" class="key-icon" />{{ column.name }}</td><td class="type-value">{{ column.type }}</td><td><span :class="['nullable-badge',{required:!column.nullable}]">{{ column.nullable ? 'NULL' : 'NOT NULL' }}</span></td><td :class="{'null-cell':column.defaultValue==null}">{{ column.defaultValue ?? '—' }}</td></tr></tbody></table></div><div v-else-if="objectView==='structure'" class="result-empty"><Icon :name="objectIcon(selectedObject.type)" :size="30" /><h3>Tento objekt nemá sloupce</h3><p>Zdrojový kód najdete na kartě Definice.</p><button class="button secondary" @click="objectView='definition'">Zobrazit definici</button></div><div v-else class="definition-view"><button class="button subtle compact" :disabled="!objectDetails?.definition" @click="copyDefinition"><Icon name="Copy" :size="14" />Kopírovat</button><pre>{{ objectDetails?.definition || 'Definice není dostupná.' }}</pre></div></section>

        <template v-else>
          <section class="editor-panel panel"><div class="query-tabs" role="tablist" aria-label="SQL dotazy"><div v-for="item in tabs" :key="item.id" :class="['query-tab',{active:currentTabId===item.id}]"><button role="tab" :aria-selected="currentTabId===item.id" :disabled="busy" @click="currentTabId=item.id"><Icon name="FileCode2" :size="14" />{{ item.name }}<span v-if="item.sql" class="unsaved-dot" title="Uloženo v tomto prohlížeči"></span></button><button class="tab-close" :disabled="busy" :aria-label="`Zavřít ${item.name}`" @click="closeTab(item.id)"><Icon name="X" :size="12" /></button></div><button class="icon-button new-tab-button" :disabled="busy" aria-label="Nový SQL dotaz" title="Nový dotaz" @click="newTab()"><Icon name="Plus" :size="16" /></button><div class="spacer"></div><span class="editor-dialect">{{ dbName(active?.type) || 'SQL' }}</span></div>
          <div class="editor-toolbar"><div class="run-controls"><button class="button primary run-button" :disabled="!sessionId || busy || exploring || !!connecting || !tab.sql.trim()" @click="run()"><Icon :name="busy ? 'LoaderCircle' : 'Play'" :class="{spinning:busy}" :size="14" :fill="busy ? 'none' : 'currentColor'" />{{ busy ? 'Provádění…' : 'Spustit dotaz' }}<kbd v-if="!busy">Ctrl ↵</kbd></button><button v-if="busy" class="button secondary compact" @click="cancelQuery"><Icon name="Square" :size="12" />Ukončit připojení</button><span v-else class="selection-hint">nebo spusťte označený SQL příkaz</span></div><div class="editor-toolbar-right"><label class="row-limit">Limit<select v-model.number="rowLimit" aria-label="Limit výsledků"><option :value="100">100 řádků</option><option :value="1000">1 000 řádků</option><option :value="10000">10 000 řádků</option></select></label><span class="toolbar-divider"></span><span v-if="active?.readOnly" class="readonly-label"><Icon name="ShieldCheck" :size="13" />Pouze čtení</span><span v-else-if="active" class="write-label">Automatické potvrzení</span></div></div>
          <SqlEditor :key="tab.id" ref="editor" v-model="tab.sql" :disabled="busy" @run="run()" />
          </section>
          <section class="results-panel panel"><header class="panel-tabs"><button :class="{active:resultView==='results'}" @click="resultView='results'"><Icon name="Table2" :size="15" />Výsledky<span v-if="tab.result?.columns.length">{{ tab.result.rows.length }}</span></button><button :class="{active:resultView==='log'}" @click="resultView='log'"><Icon name="Terminal" :size="15" />Log příkazů<span>{{ history.length }}</span><span v-if="tab.error" class="error-indicator"></span></button><div class="spacer"></div><span v-if="tab.result && !busy" class="query-success"><Icon name="CircleCheck" :size="13" />Dotaz dokončen</span><span v-if="busy" class="query-running"><Icon name="LoaderCircle" :size="13" class="spinning" />Dotaz se provádí</span><button class="icon-button" title="Historie všech dotazů" aria-label="Historie všech dotazů" @click="showHistory=true"><Icon name="History" :size="15" /></button></header><div v-if="tab.error && resultView==='results'" class="query-error" role="alert"><Icon name="CircleAlert" :size="24" /><h3>Dotaz se nepodařilo provést</h3><pre>{{ tab.error }}</pre><span>Upravte SQL příkaz nebo ověřte stav připojení.</span></div><DataGrid v-else-if="resultView==='results'" :result="tab.result" :loading="busy || initializing" /><div v-else class="execution-log"><div v-for="item in history.slice(0,100)" :key="item.id" class="log-line"><span class="log-time">{{ new Date(item.createdAt).toLocaleTimeString('cs') }}</span><Icon :name="item.status==='success' ? 'CircleCheck' : 'CircleAlert'" :class="item.status" :size="14" /><div><pre>{{ item.sql }}</pre><span>{{ item.connectionName }}<span class="dot-separator">·</span>{{ item.duration }} ms<span class="dot-separator">·</span>{{ item.error || `${item.rowCount} řádků` }}</span></div><button class="icon-button" :disabled="busy" aria-label="Otevřít dotaz z logu" title="Otevřít v editoru" @click="reuseHistory(item)"><Icon name="ArrowUpRight" :size="14" /></button></div><div v-if="!history.length" class="result-empty"><Icon name="Terminal" :size="26" /><p>Zatím nebyl proveden žádný SQL příkaz.</p></div></div></section>
        </template>
      </template>
      <footer class="statusbar"><div><span :class="sessionId ? 'live-dot' : 'disconnected-dot'"></span><span>{{ sessionId ? 'Vše připraveno' : connecting ? 'Připojování…' : 'Bez připojení' }}</span><span class="statusbar-separator">/</span><span>{{ active && sessionId ? `${dbName(active.type)} · ${objects.length} objektů` : 'Vyberte databázové připojení' }}</span></div><div><Icon name="ShieldCheck" :size="12" /><span>Vaše data zůstávají u vás</span><span class="statusbar-separator">/</span><span class="status-brand">SQLDB</span></div></footer>
    </main>
    <ConnectionModal v-if="modalOpen" :profile="editProfile" @close="modalOpen=false" @saved="saved" />
    <dialog ref="passwordDialog" class="modal password-modal" aria-labelledby="password-title" @cancel.prevent="!connecting && passwordDialog.close()"><header class="modal-heading"><span class="modal-symbol"><Icon name="KeyRound" :size="23" /></span><button class="icon-button" :disabled="!!connecting" aria-label="Zavřít" @click="passwordDialog.close();password=''" ><Icon name="X" /></button></header><h2 id="password-title">Připojit k databázi</h2><p class="muted">{{ pendingConnection?.name }} · {{ pendingConnection?.username }}@{{ pendingConnection?.host }}</p><form @submit.prevent="connect(pendingConnection,password)"><label class="field">Heslo<input v-model="password" type="password" autocomplete="current-password" autofocus :disabled="!!connecting" /></label><p class="field-help">Heslo se použije pouze pro toto připojení a neukládá se na disk.</p><p v-if="passwordError" class="error-message" role="alert">{{ passwordError }}</p><footer class="modal-footer"><button type="button" class="button secondary" :disabled="!!connecting" @click="passwordDialog.close();password=''">Zrušit</button><button class="button primary" :disabled="!!connecting"><Icon :name="connecting ? 'LoaderCircle' : 'Plug'" :class="{spinning:!!connecting}" :size="15" />{{ connecting ? 'Připojování…' : 'Připojit' }}</button></footer></form></dialog>
    <dialog ref="helpDialog" class="modal help-modal" aria-labelledby="help-title"><header class="modal-heading"><span class="modal-symbol"><Icon name="Database" :size="23" /></span><button class="icon-button" aria-label="Zavřít" @click="helpDialog.close()"><Icon name="X" /></button></header><h2 id="help-title">Vítejte v SQLDB<span class="heading-dot">.</span></h2><p>Malý workspace pro velké nápady.</p><div class="help-section"><h3>Začněte s databází</h3><p>Připojte ukázkový e-shop nebo přidejte vlastní Oracle, PostgreSQL či existující soubor SQLite. Kliknutím na objekt otevřete strukturu a definici; tlačítkem Zobrazit data vytvoříte dotaz.</p><h3>Pište a spouštějte SQL</h3><p><kbd>Ctrl + Enter</kbd> spustí označený text nebo celý editor. Jeden příkaz na spuštění, včetně celého PL/SQL bloku. Rozepsané dotazy se ukládají do tohoto prohlížeče.</p><h3>Instalace na plochu</h3><p>V Chrome nebo Edge použijte ikonu instalace v adresním řádku, případně nabídku prohlížeče → Instalovat SQLDB. Na iOS použijte Sdílet → Přidat na plochu. Produkční sestavení spustíte přes <code>npm run build</code> a <code>npm start</code>.</p><h3>Váš lokální nástroj</h3><p>SQLDB server musí běžet i po instalaci PWA. Offline je dostupné rozhraní a rozepsané dotazy. Profily a historie se ukládají do složky <code>data/</code>; SQL log může obsahovat citlivé hodnoty.</p></div><footer class="modal-footer"><button class="button primary" @click="helpDialog.close()">Pustit se do práce<Icon name="ArrowUpRight" :size="15" /></button></footer></dialog>
    <Transition name="toast"><div v-if="toast" class="toast-message" role="status"><Icon name="CircleCheck" :size="17" />{{ toast }}</div></Transition>
  </div>
</template>
