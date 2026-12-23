import { randomUUID } from 'node:crypto';

export function createQueryObserver(publish = () => {}) {
  const send = activity => { try { publish(activity); } catch { /* Monitoring must not interrupt SQL. */ } };
  return {
    async run(sql, binds, execute, {source='internal',phase='execute'} = {}) {
      let parameters=[];
      try{parameters=JSON.parse(JSON.stringify(binds??[],(key,value)=>typeof value==='bigint'?value.toString():value));}catch{}
      const query={id:randomUUID(),sql,binds:parameters,source,phase,startedAt:Date.now(),state:'running'};
      send(query);
      try {
        const result=await execute();
        send({...query,state:'success',endedAt:Date.now(),duration:Date.now()-query.startedAt});
        return result;
      } catch(error) {
        send({...query,state:'error',endedAt:Date.now(),duration:Date.now()-query.startedAt,error:error.message});
        throw error;
      }
    },
  };
}

export function createActivityState() {
  const running=new Map(), listeners=new Set();
  let last=null,closed=false;
  const snapshot=()=>({current:[...running.values()].at(-1)??null,last,closed});
  function notify(){const state=snapshot();for(const listener of listeners){try{listener(state);}catch{listeners.delete(listener);}}}
  return {
    snapshot,
    update(query) {
      if(closed)return;
      if(query.state==='running')running.set(query.id,query);
      else {
        running.delete(query.id);
        // Keep the meaningful statement after a subsequent ROLLBACK or setup command.
        if(query.phase==='execute'||!last||last.phase!=='execute')last=query;
      }
      notify();
    },
    subscribe(listener){listeners.add(listener);listener(snapshot());return()=>listeners.delete(listener);},
    close() {
      if(closed)return;
      const current=snapshot().current;
      if(current)last={...current,state:'cancelled',endedAt:Date.now(),duration:Date.now()-current.startedAt};
      running.clear();closed=true;notify();listeners.clear();
    },
  };
}
