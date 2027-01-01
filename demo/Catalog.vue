<script setup>
import { computed, ref, watch, onMounted, onUnmounted } from 'vue';
import { selectedTheme, themes, themeName } from '../client/appearance';
import { locale, t } from '../client/preferences';
import Icon from '../client/components/AppIcon.vue';
import { scenes } from './scenes';
import Samples from './Samples.vue';

const lang = computed(() => (locale.value === 'en' ? 1 : 0));
const text = (cs, en) => (lang.value ? en : cs);
const search = ref('');
const selected = ref(location.hash.slice(1));
const scene = computed(
  () => scenes.find((s) => s.id === selected.value) ?? scenes[0],
);
const collapsed = ref(innerWidth < 780);
const width = ref('100%');
const cycle = ref(0);
const state = ref('normal');
const local = computed(() => scene.value.group[1] === 'Interface');
const filtered = computed(() =>
  scenes.filter((s) =>
    [...s.title, ...s.group, ...s.parts.map((x) => x + '.vue')].some((item) =>
      item.toLowerCase().includes(search.value.trim().toLowerCase()),
    ),
  ),
);
const url = computed(
  () =>
    '/demo?' +
    new URLSearchParams({
      preview: scene.value.id,
      theme: selectedTheme.value,
      lang: locale.value,
      state: state.value,
    }),
);
// Mount a fresh document for responsive tests. The server continues to
// prohibit embedding SQLDB pages, including the live workspace.
const frame = computed(() => {
  const entry = document.querySelector(
    'script[type="module"][src]:not([src*="@vite"])',
  );
  const base = document.createElement('base');
  base.href = url.value;
  return (
    '<!doctype html><html data-ui-demo><head>' +
    base.outerHTML +
    '</head><body><div id="app"></div>' +
    entry.outerHTML +
    '</body></html>'
  );
});
function update() {
  selected.value = location.hash.slice(1);
  if (innerWidth < 780) collapsed.value = true;
}
function reset() {
  state.value = 'normal';
  cycle.value++;
}
watch(scene, reset);
watch(
  [lang, scene],
  () => {
    document.title = scene.value.title[lang.value] + ' · SQLDB UI';
  },
  { immediate: true },
);
onMounted(() => window.addEventListener('hashchange', update));
onUnmounted(() => window.removeEventListener('hashchange', update));
</script>
<template>
  <div class="catalog">
    <header>
      <button
        class="icon-button"
        :aria-label="text('Navigace', 'Navigation')"
        @click="collapsed = !collapsed"
      >
        <Icon name="Menu" />
      </button>
      <strong>SQLDB</strong><b>UI DEMO</b>
      <span class="safe"
        ><Icon
          name="ShieldCheck"
          :size="15"
        />{{ text('Pouze ukázková data', 'Sample data only') }}</span
      >
      <select
        v-model="selectedTheme"
        :aria-label="text('Motiv', 'Theme')"
      >
        <option
          v-for="item in themes"
          :key="item.id"
          :value="item.id"
        >
          {{ themeName(item) }}
        </option>
      </select>
      <select
        v-model="locale"
        :aria-label="t('settings.language')"
      >
        <option value="cs">Čeština</option>
        <option value="en">English</option>
      </select>
    </header>
    <div class="layout">
      <aside v-if="!collapsed">
        <input
          v-model="search"
          type="search"
          :aria-label="text('Hledat komponentu', 'Find component')"
          :placeholder="text('Hledat komponentu…', 'Find component…')"
        />
        <nav>
          <template
            v-for="(s, i) in filtered"
            :key="s.id"
          >
            <h3 v-if="!i || filtered[i - 1].group[1] !== s.group[1]">
              {{ s.group[lang] }}
            </h3>
            <a
              :href="'#' + s.id"
              :aria-current="s === scene ? 'page' : undefined"
              @click="s === scene && update()"
            >
              <Icon
                :name="s.icon"
                :size="16"
              />{{ s.title[lang] }}
            </a>
          </template>
          <p v-if="!filtered.length">{{ t('parameters.empty') }}</p>
        </nav>
      </aside>
      <main>
        <div class="intro">
          <div>
            <h1>{{ scene.title[lang] }}</h1>
            <code>{{ scene.parts.join(' · ') }}</code>
          </div>
          <div class="tools">
            <select
              v-if="
                [
                  'results',
                  'editor',
                  'explorer',
                  'sessions',
                  'tests',
                  'files',
                ].includes(scene.id)
              "
              v-model="state"
              :aria-label="text('Stav', 'State')"
            >
              <option value="normal">{{ text('Výchozí', 'Default') }}</option>
              <option value="empty">{{ text('Bez dat', 'Empty') }}</option>
              <option value="error">{{ text('Chyba', 'Error') }}</option>
              <option value="slow">
                {{ text('Pomalé načítání', 'Slow loading') }}
              </option>
            </select>
            <select
              v-model="width"
              :aria-label="text('Šířka', 'Width')"
            >
              <option value="100%">
                {{ text('Celá šířka', 'Full width') }}
              </option>
              <option
                v-for="n in [1280, 768, 390]"
                :key="n"
                :value="n + 'px'"
              >
                {{ n }} px
              </option>
            </select>
            <button
              class="button secondary"
              @click="reset"
            >
              <Icon
                name="RefreshCw"
                :size="15"
              />Reset
            </button>
            <a
              v-if="!local"
              :href="url"
              target="_blank"
              rel="noopener"
              class="icon-button"
              :aria-label="text('Otevřít zvlášť', 'Open separately')"
              ><Icon name="ExternalLink"
            /></a>
          </div>
        </div>
        <div class="stage">
          <div
            class="canvas"
            :style="{ width }"
          >
            <Samples
              v-if="local"
              :key="scene.id + cycle"
              :scene="scene.id"
            />
            <iframe
              v-else
              :key="url + cycle"
              :title="scene.title[lang]"
              :srcdoc="frame"
            />
          </div>
        </div>
      </main>
    </div>
  </div>
</template>
<style scoped>
.catalog {
  height: 100dvh;
  display: flex;
  flex-direction: column;
  font-size: 0.875rem;
}
header,
.intro,
.tools,
.layout,
nav a,
.safe {
  display: flex;
  align-items: center;
  gap: 10px;
}
header {
  height: 56px;
  padding: 0 18px;
  background: var(--panel);
  border-bottom: 1px solid var(--line);
}
strong {
  font-size: 1.24rem;
  letter-spacing: -0.04em;
}
b {
  color: var(--green);
  font-size: 0.68rem;
  letter-spacing: 0.1em;
  border: 1px solid currentColor;
  padding: 3px 6px;
  border-radius: 4px;
  margin-right: auto;
}
.safe {
  color: var(--muted);
  gap: 5px;
  font-size: 0.8rem;
  margin-right: 10px;
}
select,
input {
  height: 33px;
  padding: 0 9px;
  min-width: 0;
}
.layout {
  flex: 1;
  min-height: 0;
  align-items: stretch;
  gap: 0;
}
aside {
  background: var(--panel);
  padding: 16px 10px 0;
  width: 228px;
  flex-shrink: 0;
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
}
aside input {
  width: 100%;
  flex-shrink: 0;
}
nav {
  overflow: auto;
  padding-bottom: 22px;
}
nav a,
.tools a {
  color: inherit;
  text-decoration: none;
}
nav a {
  padding: 9px;
  border-radius: 6px;
  gap: 10px;
}
nav a:hover,
nav a[aria-current] {
  background: color-mix(in srgb, var(--green) 11%, transparent);
  color: var(--green);
}
nav a[aria-current] {
  font-weight: 600;
}
h3 {
  margin: 19px 8px 7px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--muted);
  font-size: 0.68rem;
}
main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.intro {
  padding: 15px 20px;
  justify-content: space-between;
  flex-wrap: wrap;
}
.tools {
  flex-wrap: wrap;
  gap: 6px;
}
h1 {
  font-size: 1.25rem;
  margin: 0 0 3px;
  letter-spacing: -0.03em;
}
code {
  font: 0.72rem var(--mono);
  color: var(--muted);
  overflow-wrap: anywhere;
}
.stage {
  flex: 1;
  overflow: auto;
  padding: 0 16px 16px;
}
.canvas {
  height: 100%;
  min-height: 350px;
  margin: auto;
  background: var(--panel);
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 10px;
  container-type: inline-size;
}
iframe {
  width: 100%;
  height: 100%;
  border: 0;
  display: block;
}
@media (max-width: 780px) {
  aside {
    position: absolute;
    inset: 56px auto 0 0;
    z-index: 5;
    box-shadow: 8px 12px 30px #0004;
  }
  .safe {
    display: none;
  }
  header {
    padding: 0 7px;
    gap: 5px;
  }
  select {
    max-width: 118px;
  }
  .intro {
    padding: 10px;
  }
  .stage {
    padding: 0 6px 6px;
  }
  b {
    white-space: nowrap;
    font-size: 0.59rem;
  }
}
</style>
