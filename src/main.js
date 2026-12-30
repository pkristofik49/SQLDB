import { createApp } from 'vue';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/dm-sans/400-italic.css';
import '@fontsource/dm-sans/500-italic.css';
import '@fontsource/dm-sans/600-italic.css';
import '@fontsource/dm-sans/700-italic.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/ibm-plex-mono/700.css';
import '@fontsource/ibm-plex-mono/400-italic.css';
import '@fontsource/ibm-plex-mono/700-italic.css';
import App from './App.vue';
import { prepareWorkspace } from './migrate-workspace.js';
import { readWorksheets } from './worksheet-files';
import './style.css';
import './themes.css';
import './activity.css';
import './structure.css';
import { registerSW } from 'virtual:pwa-register';

registerSW({
  onNeedRefresh() {
    window.dispatchEvent(new Event('sqldb-update'));
  },
});
prepareWorkspace().then(async () => {
  const saved = await readWorksheets();
  createApp(App).provide('savedWorksheets', saved).mount('#app');
});
import './workspace.css';
import './connections.css';
import './splitters.css';
import './definition-settings.css';
import './grid.css';
