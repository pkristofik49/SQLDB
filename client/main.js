import './ui-styles';
import { createApp } from 'vue';
import App from './App.vue';
import { api } from './api';
import { prepareWorkspace } from './migrate-workspace.js';
import { readWorksheets } from './worksheet-files';
import { registerSW } from 'virtual:pwa-register';

registerSW({
  onNeedRefresh() {
    window.dispatchEvent(new Event('sqldb-update'));
  },
});
prepareWorkspace(api).then(async () => {
  const saved = await readWorksheets();
  createApp(App).provide('savedWorksheets', saved).mount('#app');
});
