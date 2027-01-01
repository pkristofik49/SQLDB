// Run before preferences, appearance or worksheet modules are imported.
// Every preview has its own document and its own temporary storage.
const values = new Map();
Object.defineProperty(window, 'localStorage', {
  value: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  },
});
const params = new URL(document.baseURI).searchParams;
const theme = params.get('theme') || 'dark';
const scene = params.get('preview');
localStorage.setItem('sqldb-locale', params.get('lang') === 'en' ? 'en' : 'cs');
localStorage.setItem(
  'sqldb-theme',
  theme.startsWith('light') ? 'light' : 'dark',
);
localStorage.setItem('sqldb-theme-id', theme);
if (scene) {
  document.title = 'SQLDB · UI DEMO · ' + scene;
  import('./preview').then(({ mount }) => mount(scene));
} else {
  import('./catalog');
}
