import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { api } from './api';
import { t } from './preferences';

export function useServerStatus(build, preview) {
  const display = window.matchMedia(
    '(display-mode: standalone), (display-mode: minimal-ui), ' +
      '(display-mode: window-controls-overlay)',
  );
  const installed = () => display.matches || navigator.standalone === true;
  const standalone = ref(installed());
  const updateDisplay = () => (standalone.value = installed());
  const reachable = ref(null);
  const statusLabel = computed(() => {
    if (reachable.value === null) return t('bar.checking');
    return reachable.value ? t('bar.connected') : t('bar.disconnected');
  });
  let request, timer;
  async function checkServer() {
    const first = !request;
    request?.abort();
    const current = new AbortController();
    request = current;
    const timeout = setTimeout(() => current.abort(), 5000);
    try {
      const health = await api(first ? '/health' : '/health?ping=1', {
        signal: current.signal,
      });
      if (request !== current) return;
      reachable.value = health.ok === true;
      if (health.commit) build.value = health;
    } catch {
      if (request === current) reachable.value = false;
    } finally {
      clearTimeout(timeout);
    }
  }
  function refresh() {
    if (!document.hidden) checkServer();
  }
  onMounted(() => {
    display.addEventListener('change', updateDisplay);
    checkServer();
    if (preview) return;
    timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
  });
  onBeforeUnmount(() => {
    clearInterval(timer);
    request?.abort();
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('online', refresh);
    window.removeEventListener('offline', refresh);
    display.removeEventListener('change', updateDisplay);
  });
  return { standalone, reachable, statusLabel, checkServer };
}
