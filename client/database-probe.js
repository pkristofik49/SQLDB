import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { api } from './api';
import { t } from './preferences';
import { adapterFor } from './adapters.js';
import { endpointFields } from '../shared/database-engines.js';

export function useDatabaseProbe(form, database, createFile) {
  const file = ref('');
  const result = ref('');
  const feedback = ref('');
  const checking = ref(false);
  const target = computed(() => {
    return { type: form.value.type, ...endpointFields(form.value) };
  });
  const ready = computed(() => {
    const p = target.value;
    if (!form.value.name.trim() || createFile.value) return false;
    return adapterFor(p.type).connection.ready(p);
  });
  let version = 0,
    timer;
  function reset() {
    clearTimeout(timer);
    version++;
    file.value = result.value = feedback.value = '';
    checking.value = false;
  }
  async function check(manual = false) {
    reset();
    const current = version;
    checking.value = manual;
    try {
      const { status, method } = await api('/databases/test', {
        method: 'POST',
        body: { ...target.value, name: form.value.name.trim() || 'SQLDB' },
      });
      if (current !== version) return;
      file.value = status || '';
      if (manual) {
        result.value = status && status !== 'valid' ? 'failed' : 'passed';
        if (result.value === 'passed')
          feedback.value = t(`connection.probe.${method}`);
      }
      return status;
    } catch (e) {
      if (current !== version) return;
      feedback.value = e.message;
      result.value = 'failed';
    } finally {
      if (current === version) checking.value = false;
    }
  }
  if (database) {
    watch(
      [target, createFile],
      ([p]) => {
        reset();
        if (
          adapterFor(p.type).connection.autoProbe &&
          adapterFor(p.type).connection.ready(p) &&
          !createFile.value
        )
          timer = setTimeout(() => check(), 350);
      },
      { immediate: true, flush: 'sync' },
    );
    onBeforeUnmount(reset);
  }
  return { file, result, feedback, checking, ready, check };
}
