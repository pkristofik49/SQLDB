import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const defaultPanes = ['connections', 'explorer', 'projects'];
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
  const preferredConnections = ref(
    Number.isFinite(saved?.connectionsRatio)
      ? clamp(saved.connectionsRatio, 0.1, 0.9)
      : 0.5,
  );
  const sidebarHeight = ref(600);
  const order = saved?.paneOrder;
  const paneOrder = ref(
    Array.isArray(order) &&
      order.length === defaultPanes.length &&
      defaultPanes.every((key) => order.includes(key))
      ? order
      : [...defaultPanes],
  );
  const upperPane = computed(() =>
    paneOrder.value.find((name) => name !== 'projects'),
  );
  const connectionsCollapsed = ref(saved?.connectionsCollapsed === true);
  const explorerCollapsed = ref(saved?.explorerCollapsed === true);
  const projectsCollapsed = ref(saved?.projectsCollapsed !== false);
  watch(
    [connectionsCollapsed, explorerCollapsed, projectsCollapsed, paneOrder],
    saveLayout,
  );
  const sidebarUsable = computed(() => Math.max(1, sidebarHeight.value - 10));
  const connectionsMin = computed(
    () =>
      (Math.min(210, sidebarUsable.value * 0.5) / sidebarUsable.value) * 100,
  );
  const connectionsMax = computed(
    () =>
      (1 - Math.min(160, sidebarUsable.value * 0.5) / sidebarUsable.value) *
      100,
  );
  const connectionsPercent = computed({
    get: () =>
      clamp(
        preferredConnections.value * 100,
        connectionsMin.value,
        connectionsMax.value,
      ),
    set: (value) => {
      preferredConnections.value = value / 100;
    },
  });
  const connectionsHeight = computed(() =>
    Math.round((sidebarUsable.value * connectionsPercent.value) / 100),
  );
  const reversed = computed(() => upperPane.value === 'explorer');
  const upperPercent = computed({
    get: () =>
      reversed.value
        ? 100 - connectionsPercent.value
        : connectionsPercent.value,
    set: (value) => {
      connectionsPercent.value = reversed.value ? 100 - value : value;
    },
  });
  const upperMin = computed(() =>
    reversed.value ? 100 - connectionsMax.value : connectionsMin.value,
  );
  const upperMax = computed(() =>
    reversed.value ? 100 - connectionsMin.value : connectionsMax.value,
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
          connectionsRatio: preferredConnections.value,
          connectionsCollapsed: connectionsCollapsed.value,
          explorerCollapsed: explorerCollapsed.value,
          projectsCollapsed: projectsCollapsed.value,
          paneOrder: paneOrder.value,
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
    sidebarHeight,
    paneOrder,
    upperPane,
    sidebarUsable,
    connectionsCollapsed,
    explorerCollapsed,
    projectsCollapsed,
    upperPercent,
    upperMin,
    upperMax,
    connectionsHeight,
    editorPercent,
    editorMin,
    editorMax,
    editorHeight,
    usableHeight,
    queryArea,
    saveLayout,
  };
}
