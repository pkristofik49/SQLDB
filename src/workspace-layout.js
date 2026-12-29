import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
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
        }),
      );
    } catch {}
  }
  let observer;
  watch(
    queryArea,
    (element) => {
      observer?.disconnect();
      if (!element) return;
      queryHeight.value = element.clientHeight;
      observer = new ResizeObserver(() => {
        queryHeight.value = element.clientHeight;
      });
      observer.observe(element);
    },
    { flush: 'post' },
  );
  const resized = () => {
    width.value = window.innerWidth;
  };
  onMounted(() => window.addEventListener('resize', resized));
  onBeforeUnmount(() => {
    observer?.disconnect();
    window.removeEventListener('resize', resized);
  });
  return {
    sidebarWidth,
    sidebarMin,
    sidebarMax,
    sidebarDefault,
    editorPercent,
    editorMin,
    editorMax,
    editorHeight,
    usableHeight,
    queryArea,
    saveLayout,
  };
}
