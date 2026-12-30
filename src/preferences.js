import { ref, watch } from 'vue';
import { translate, translateMessage } from '../shared/i18n';

function read(key, fallback, allowed) {
  try {
    const value = localStorage.getItem(key);
    return allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
export const locale = ref(read('sqldb-locale', 'cs', ['cs', 'en']));
export const theme = ref(read('sqldb-theme', 'dark', ['dark', 'light']));
const formatKey = 'sqldb-format-session-sql';
export const formatSessionSql = ref(
  read(formatKey, 'false', ['true', 'false']) === 'true',
);
watch(formatSessionSql, (enabled) => {
  try {
    localStorage.setItem(formatKey, String(enabled));
  } catch {}
});
export const syntaxTheme = ref(
  read('sqldb-syntax-theme', 'auto', ['auto', 'light', 'dark', 'navigator']),
);
export const t = (key, params) => translate(locale.value, key, params);
export const messageText = (value) => translateMessage(locale.value, value);
watch(
  locale,
  (value) => {
    document.documentElement.lang = value;
    document.title = t('app.title');
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute('content', t('app.description'));
    try {
      localStorage.setItem('sqldb-locale', value);
    } catch {}
  },
  { immediate: true, flush: 'sync' },
);
watch(
  [syntaxTheme, theme],
  ([palette, mode]) => {
    document.documentElement.dataset.syntax =
      palette === 'auto' ? mode : palette;
    try {
      localStorage.setItem('sqldb-syntax-theme', palette);
    } catch {}
  },
  { immediate: true, flush: 'sync' },
);
watch(
  theme,
  (value) => {
    document.documentElement.dataset.theme = value;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', value === 'light' ? '#f5f8f6' : '#101619');
    try {
      localStorage.setItem('sqldb-theme', value);
    } catch {}
  },
  { immediate: true, flush: 'sync' },
);
