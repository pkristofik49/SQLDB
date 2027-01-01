import { ref, computed, watch, onMounted, onBeforeUnmount, provide } from 'vue';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const defaultPanes = [
  'connections',
  'explorer',
  'projects',
  'files',
  'locations',
];
export function useWorkspaceLayout() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem('sqldb-layout'));
  } catch {}
  const width = ref(window.innerWidth);
  const preferredWidth = ref(
    Number.isFinite(saved?.sidebarWidth)
      ? clamp(saved.sidebarWidth, 160, 1200)
      : null,
  );
  const preferredRatio = ref(
    Number.isFinite(saved?.editorRatio)
      ? clamp(saved.editorRatio, 0.1, 0.9)
      : 0.5,
  );
  const ratio = Number.isFinite(saved?.connectionsRatio)
    ? clamp(saved.connectionsRatio, 0.1, 0.9)
    : 0.5;
  const paneSizes = ref({
    'connections-explorer': { connections: ratio, explorer: 1 - ratio },
    ...saved?.paneSizes,
  });
  const order = Array.isArray(saved?.paneOrder)
    ? saved.paneOrder.filter((key) => defaultPanes.includes(key))
    : [];
  const paneOrder = ref([...new Set([...order, ...defaultPanes])]);
  const connectionsCollapsed = ref(saved?.connectionsCollapsed === true);
  const flatConnections = ref(saved?.flatConnections === true);
  const databaseFields = ref({
    category: saved?.databaseFields?.category !== false,
    location: saved?.databaseFields?.location !== false,
  });
  const explorerCollapsed = ref(saved?.explorerCollapsed === true);
  const projectsCollapsed = ref(saved?.projectsCollapsed !== false);
  const filesCollapsed = ref(saved?.filesCollapsed === true);
  const locationsCollapsed = ref(saved?.locationsCollapsed === true);
  const hidden = ref(
    defaultPanes.filter(
      (name) =>
        saved?.hiddenPanes?.includes?.(name) ||
        (['files', 'locations'].includes(name) && !order.includes(name)),
    ),
  );
  const visibleOrder = computed({
    get: () => paneOrder.value.filter((name) => !hidden.value.includes(name)),
    set: (order) => {
      let index = 0;
      paneOrder.value = paneOrder.value.map((name) =>
        hidden.value.includes(name) ? name : order[index++],
      );
    },
  });
  const maximized = ref('');
  provide('maximizedPane', maximized);
  function collapseState(name, stored) {
    return computed({
      get: () => (maximized.value ? maximized.value !== name : stored.value),
      set: (value) => {
        maximized.value = '';
        stored.value = value;
      },
    });
  }
  function togglePane(name) {
    maximized.value = '';
    hidden.value = hidden.value.includes(name)
      ? hidden.value.filter((key) => key !== name)
      : [...hidden.value, name];
  }
  watch(
    [
      connectionsCollapsed,
      flatConnections,
      databaseFields,
      explorerCollapsed,
      projectsCollapsed,
      filesCollapsed,
      locationsCollapsed,
      paneOrder,
      hidden,
    ],
    saveLayout,
  );
  const sidebarDefault = computed(() =>
    width.value <= 680
      ? 238
      : width.value <= 900
        ? 215
        : width.value >= 1600
          ? 285
          : 264,
  );
  const sidebarMin = computed(() => (width.value <= 680 ? 160 : 180));
  const sidebarMax = computed(() =>
    width.value <= 680
      ? width.value - 52
      : Math.max(
          180,
          Math.min(560, width.value - (width.value > 900 ? 660 : 488)),
        ),
  );
  const sidebarWidth = computed({
    get: () =>
      clamp(
        preferredWidth.value ?? sidebarDefault.value,
        sidebarMin.value,
        sidebarMax.value,
      ),
    set: (value) => {
      preferredWidth.value = value;
    },
  });
  const queryArea = ref(null),
    queryHeight = ref(500);
  const usableHeight = computed(() => Math.max(1, queryHeight.value - 10));
  const editorMin = computed(
    () => (Math.min(200, usableHeight.value * 0.6) / usableHeight.value) * 100,
  );
  const editorMax = computed(
    () =>
      (1 - Math.min(180, usableHeight.value * 0.4) / usableHeight.value) * 100,
  );
  const editorPercent = computed({
    get: () =>
      clamp(preferredRatio.value * 100, editorMin.value, editorMax.value),
    set: (value) => {
      preferredRatio.value = value / 100;
    },
  });
  const editorHeight = computed(() =>
    Math.round((usableHeight.value * editorPercent.value) / 100),
  );
  function saveLayout() {
    try {
      localStorage.setItem(
        'sqldb-layout',
        JSON.stringify({
          sidebarWidth: preferredWidth.value,
          editorRatio: preferredRatio.value,
          paneSizes: paneSizes.value,
          connectionsCollapsed: connectionsCollapsed.value,
          flatConnections: flatConnections.value,
          databaseFields: databaseFields.value,
          explorerCollapsed: explorerCollapsed.value,
          projectsCollapsed: projectsCollapsed.value,
          filesCollapsed: filesCollapsed.value,
          locationsCollapsed: locationsCollapsed.value,
          paneOrder: paneOrder.value,
          hiddenPanes: hidden.value,
        }),
      );
    } catch {}
  }
  const observers = [];
  function observeHeight(target, height) {
    let observer;
    watch(
      target,
      (element) => {
        observer?.disconnect();
        if (!element) return;
        height.value = element.clientHeight;
        observer = new ResizeObserver(() => {
          height.value = element.clientHeight;
        });
        observer.observe(element);
      },
      { flush: 'post' },
    );
    observers.push(() => observer?.disconnect());
  }
  observeHeight(queryArea, queryHeight);
  const resized = () => {
    width.value = window.innerWidth;
  };
  onMounted(() => window.addEventListener('resize', resized));
  onBeforeUnmount(() => {
    observers.forEach((disconnect) => disconnect());
    window.removeEventListener('resize', resized);
  });
  return {
    sidebarWidth,
    sidebarMin,
    sidebarMax,
    sidebarDefault,
    paneSizes,
    paneOrder: visibleOrder,
    togglePane,
    connectionsCollapsed: collapseState('connections', connectionsCollapsed),
    flatConnections,
    databaseFields,
    explorerCollapsed: collapseState('explorer', explorerCollapsed),
    projectsCollapsed: collapseState('projects', projectsCollapsed),
    filesCollapsed: collapseState('files', filesCollapsed),
    locationsCollapsed: collapseState('locations', locationsCollapsed),
    editorPercent,
    editorMin,
    editorMax,
    editorHeight,
    usableHeight,
    queryArea,
    saveLayout,
  };
}
