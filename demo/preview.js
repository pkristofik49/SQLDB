import '../client/ui-styles';
import { createApp, nextTick } from 'vue';
import App from '../client/App.vue';
import { activityStream } from './fixtures';
import { t } from '../client/preferences';

async function show(scene, ui) {
  const profile = ui.connections.value[0];
  const db = ui.catalog.value[0];
  const state = ui.activeState.value;
  ui.sidebarOpen.value = ['explorer', 'projects', 'tree', 'files'].includes(
    scene,
  );
  if (['settings', 'colors', 'grid'].includes(scene)) {
    ui.settingsOpen.value = true;
    await nextTick();
    if (scene !== 'settings') {
      const label = t(scene === 'grid' ? 'grid.title' : 'display.title');
      const buttons = document.querySelectorAll('.app-settings nav button');
      Array.from(buttons)
        .find((b) => b.textContent.trim() === label)
        ?.click();
    }
  }
  if (scene === 'history') ui.historyPage.value = 'sql';
  if (scene === 'network') ui.historyPage.value = 'network';
  if (scene === 'help') ui.helpDialog.value.showModal();
  if (scene === 'database') ui.hierarchyModal('database', null, db);
  if (scene === 'postgres' || scene === 'sqlite') {
    const target = ui.catalog.value.find((item) => item.type === scene);
    ui.hierarchyModal('database', null, target);
  }
  if (scene === 'user') ui.hierarchyModal('user', db, profile);
  if (scene === 'expiry')
    ui.oraclePassword.value.show(profile, 'ORA-28002 · 7 days', () => {});
  if (scene === 'folder') ui.openFolder();
  if (scene === 'proxy')
    ui.proxyDialog.value = {
      user: profile,
      proxy: ui.connections.value.at(-1),
    };
  if (scene === 'files') ui.browseFiles('p');
  if (scene === 'projects') {
    await nextTick();
    document.querySelector('.project-row button:last-child')?.click();
  }
  if (scene === 'explorer') state.closedGroups.clear();
  if (scene === 'structure' || scene === 'ddl') {
    await ui.openObject(state.objects[0]);
    if (scene === 'ddl') await ui.loadObjectView('definition');
  }
  if (scene === 'sessions' || scene === 'plan') {
    ui.openMonitor(profile);
    if (scene === 'plan') ui.tab.value.monitor.detail = 'plan';
  }
  if (scene === 'activity') {
    await nextTick();
    document.querySelector('.query-activity')?.click();
  }
  if (scene === 'compare') {
    ui.openComparison(profile);
    ui.tab.value.compare.target.session = state.sessionId;
    ui.tab.value.compare.target.schema = 'REPORTS';
  }
  if (scene === 'tests') ui.openTests(profile);
  if (scene === 'output') {
    const doc = ui.tab.value;
    doc.serverOutput = true;
    doc.sql = "BEGIN\n  DBMS_OUTPUT.PUT_LINE('Order 1482');\nEND;";
    await ui.run();
    doc.resultView = 'output';
  }
  await nextTick();
  document.documentElement.dataset.scene = scene;
}
export function mount(scene) {
  localStorage.setItem(
    'sqldb-layout',
    JSON.stringify({
      connectionsCollapsed: scene === 'projects' || scene === 'explorer',
      explorerCollapsed: scene === 'projects' || scene === 'tree',
      projectsCollapsed: scene !== 'projects',
      sidebarWidth: 320,
    }),
  );
  createApp(App)
    .provide('savedWorksheets', null)
    .provide('componentPreview', (ui) => show(scene, ui))
    .provide('activityStream', activityStream)
    .mount('#app');
}
