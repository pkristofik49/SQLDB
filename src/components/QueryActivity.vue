<script setup>
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { t, locale, messageText } from '../preferences';
import Icon from './AppIcon.vue';

const props=defineProps({sessionId:String,connectionName:String});
const emit=defineEmits(['closed']);
const snapshot=shallowRef({current:null,last:null}),unavailable=ref(false),now=ref(Date.now()),dialog=ref(null),detail=shallowRef(null);
let stream=null,clock;
watch(()=>props.sessionId,(id,previous,onCleanup)=>{
  stream?.close();stream=null;snapshot.value={current:null,last:null};unavailable.value=false;
  if(!id)return;
  const source=new EventSource(`/api/sessions/${encodeURIComponent(id)}/activity`);stream=source;
  source.onopen=()=>{if(stream===source)unavailable.value=false;};
  source.onerror=()=>{if(stream===source)unavailable.value=true;};
  source.addEventListener('activity',event=>{
    if(stream!==source)return;
    try {
      snapshot.value=JSON.parse(event.data);unavailable.value=false;now.value=Date.now();
      if(snapshot.value.closed){source.close();emit('closed',id);}
    }catch{unavailable.value=true;}
  });
  onCleanup(()=>{source.close();if(stream===source)stream=null;});
},{immediate:true});
const query=computed(()=>snapshot.value.current||snapshot.value.last);
const running=computed(()=>!!snapshot.value.current&&!unavailable.value);
const label=computed(()=>unavailable.value?'activity.unavailable':running.value
  ?query.value.phase==='prepare'?'activity.preparing':'activity.running'
  :query.value?.state==='error'?'activity.failed':query.value?'activity.last':'activity.idle');
const duration=computed(()=>{
  if(!query.value||unavailable.value)return '';
  const elapsed=running.value?Math.max(0,now.value-query.value.startedAt):query.value.duration??0;
  return `${Math.round(elapsed).toLocaleString(locale.value)} ms`;
});
function showDetails(){if(!query.value)return;detail.value={...query.value,connectionName:props.connectionName};dialog.value.showModal();}
onMounted(()=>{clock=setInterval(()=>now.value=Date.now(),250);});
onBeforeUnmount(()=>{stream?.close();clearInterval(clock);});
</script>

<template>
  <section class="query-activity" :class="{running,failed:query?.state==='error'}" :aria-label="t('activity.label')">
    <Icon :name="unavailable?'WifiOff':running?'LoaderCircle':query?.state==='error'?'CircleAlert':'Terminal'" :class="{spinning:running}" :size="14" />
    <span class="query-activity-label" role="status">{{ t(label) }}</span>
    <span v-if="query" class="query-activity-source">{{ t(query.source==='user'?'activity.user':'activity.internal') }}</span>
    <button class="query-activity-sql" :disabled="!query" :title="query?.sql" :aria-label="t('activity.details')" :aria-describedby="query?'current-sql-text':undefined" @click="showDetails"><code id="current-sql-text">{{ query?.sql || t('activity.empty') }}</code></button>
    <span v-if="duration" class="query-activity-duration">{{ duration }}</span>
    <button v-if="query" class="icon-button" :title="t('activity.details')" :aria-label="t('activity.expand')" @click="showDetails"><Icon name="ExternalLink" :size="13" /></button>
  </section>
  <dialog ref="dialog" class="modal query-activity-modal" aria-labelledby="activity-title">
    <header class="modal-heading"><span class="modal-symbol"><Icon name="Terminal" :size="23" /></span><button class="icon-button" :aria-label="t('common.close')" @click="dialog.close()"><Icon name="X" /></button></header>
    <h2 id="activity-title">{{ t('activity.details') }}</h2>
    <p class="muted">{{ detail?.connectionName }} · {{ t(detail?.source==='user'?'activity.user':'activity.internal') }}</p>
    <pre class="activity-detail-code">{{ detail?.sql }}</pre>
    <template v-if="detail?.binds?.length"><h3>{{ t('activity.binds') }}</h3><pre class="activity-detail-bindings">{{ JSON.stringify(detail.binds,null,2) }}</pre></template>
    <p v-if="detail?.error" class="error-message">{{ messageText(detail.error) }}</p>
  </dialog>
</template>
