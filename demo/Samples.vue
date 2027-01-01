<script setup>
import { ref, computed } from 'vue';
import { t, locale } from '../client/preferences';
import { icons } from '../client/icons';
import Icon from '../client/components/AppIcon.vue';
import DatabaseIcon from '../client/components/DatabaseIcon.vue';
import EditorSwitch from '../client/components/EditorSwitch.vue';
import ConnectionToggle from '../client/components/ConnectionToggle.vue';
import SchemaRefresh from '../client/components/SchemaRefresh.vue';
import FontStyleSelect from '../client/components/FontStyleSelect.vue';
import ActionDialog from '../client/components/ActionDialog.vue';
import DirectoryPicker from '../client/components/DirectoryPicker.vue';
import KillSessionDialog from '../client/components/KillSessionDialog.vue';
import { question, confirmAction, requestText } from '../client/dialog';

defineProps({ scene: String });
const label = (cs, en) => (locale.value === 'cs' ? cs : en);
const engine = ref('oracle');
const enabled = ref(true);
const busy = ref(false);
const connected = ref(false);
const disabled = ref(false);
const checked = ref(true);
const name = ref('Atlas');
const font = ref('normal');
const query = ref('');
const size = ref(20);
const dialog = ref('');
const last = ref('');
const names = computed(() =>
  Object.keys(icons).filter((n) =>
    n.toLowerCase().includes(query.value.toLowerCase()),
  ),
);
function run() {
  busy.value = true;
  setTimeout(() => {
    busy.value = false;
    last.value = label('Dokončeno', 'Completed');
  }, 1000);
}
async function confirm() {
  last.value = (await confirmAction(t('history.clearConfirm'), 'history.clear'))
    ? t('history.cleared')
    : t('common.cancel');
}
async function input() {
  last.value =
    (await requestText(t('export.target'), 'export.download', (v) =>
      v.trim() ? '' : t('export.targetRequired'),
    )) ?? t('common.cancel');
}
function pick(path) {
  last.value = path;
  dialog.value = '';
}
</script>
<template>
  <div class="samples">
    <template v-if="scene === 'controls'">
      <div class="line">
        <EditorSwitch
          v-model="disabled"
          :label="label('Zakázat prvky', 'Disable controls')"
        />
        <span role="status">{{ last }}</span>
      </div>
      <div class="blocks">
        <section>
          <h2>{{ label('Tlačítka', 'Buttons') }}</h2>
          <div class="line">
            <button
              class="button primary"
              :disabled="disabled || busy"
              @click="run"
            >
              <Icon
                :name="busy ? 'LoaderCircle' : 'Play'"
                :class="{ spinning: busy }"
                :size="15"
              />
              {{ label('Spustit', 'Run') }}
            </button>
            <button
              class="button secondary"
              :disabled="disabled"
              @click="name = 'Atlas'"
            >
              {{ t('display.reset') }}
            </button>
            <button
              class="button subtle"
              :disabled="disabled"
              @click="last = t('common.cancel')"
            >
              {{ t('common.cancel') }}
            </button>
          </div>
          <div class="line">
            <button
              class="button danger-hover modal-delete"
              :disabled="disabled"
              @click="confirm"
            >
              <Icon
                name="Trash2"
                :size="16"
              />{{ t('common.delete') }}
            </button>
            <ConnectionToggle
              :connected="connected"
              :disabled="disabled"
              name="Atlas"
              @connect="connected = true"
              @disconnect="connected = false"
            />
            <SchemaRefresh
              name="SALES"
              :busy="disabled || busy"
              :loading="busy"
              @refresh="run"
            />
            <span>{{
              t(connected ? 'common.connected' : 'common.disconnected')
            }}</span>
          </div>
        </section>
        <section>
          <h2>{{ label('Volby a přepínače', 'Selections and switches') }}</h2>
          <div class="line">
            <EditorSwitch
              v-model="enabled"
              :disabled="disabled"
              label="Autocommit"
            />
            <label
              ><input
                v-model="checked"
                type="checkbox"
                :disabled="disabled"
              />Read only</label
            >
          </div>
          <div class="line">
            <label
              v-for="db in ['oracle', 'postgres', 'sqlite']"
              :key="db"
            >
              <input
                v-model="engine"
                type="radio"
                :disabled="disabled"
                :value="db"
              />
              <DatabaseIcon :type="db" />{{ db }}
            </label>
          </div>
        </section>
        <section>
          <h2>{{ label('Formulář', 'Form') }}</h2>
          <label class="field"
            >{{ t('hierarchy.databaseName')
            }}<input
              v-model="name"
              :disabled="disabled"
          /></label>
          <label class="field"
            >{{ t('grid.fontStyle')
            }}<FontStyleSelect
              v-model="font"
              :disabled="disabled"
          /></label>
          <label class="field"
            >SQL<textarea
              :disabled="disabled"
              rows="3"
            >
select * from customers;</textarea>
          </label>
        </section>
        <section>
          <h2>{{ label('Stavy', 'States') }}</h2>
          <div class="line">
            <Icon
              name="CircleCheck"
              :size="17"
            />{{ name }} · {{ engine }}
          </div>
          <div class="line">
            <Icon
              name="LoaderCircle"
              class="spinning"
              :size="17"
            />{{ t('activity.loading') }}
          </div>
          <div class="error-message">
            <Icon
              name="CircleAlert"
              :size="16"
            />
            ORA-00904 · INVALID_IDENTIFIER
          </div>
          <div class="line">
            <kbd>Ctrl</kbd> + <kbd>Enter</kbd><kbd>F8</kbd><kbd>F9</kbd>
          </div>
        </section>
      </div>
    </template>
    <template v-else-if="scene === 'icons'">
      <div class="line">
        <input
          v-model="query"
          type="search"
          :placeholder="label('Název ikony', 'Icon name')"
        />
        <label
          >{{ size }} px<input
            type="range"
            min="12"
            max="40"
            v-model.number="size"
        /></label>
        <code>{{ last }}</code>
      </div>
      <div class="icons">
        <button
          v-for="n in names"
          :key="n"
          :aria-pressed="last === n"
          @click="last = n"
        >
          <Icon
            :name="n"
            :size="size"
          />{{ n }}
        </button>
        <button
          v-for="db in ['oracle', 'postgres', 'sqlite']"
          :key="db"
          @click="last = db"
        >
          <DatabaseIcon
            :type="db"
            :size="size"
          />{{ db }}
        </button>
      </div>
    </template>
    <template v-else>
      <div class="line">
        <button
          class="button secondary"
          @click="confirm"
        >
          {{ t('dialog.confirm') }}
        </button>
        <button
          class="button secondary"
          @click="input"
        >
          {{ t('export.insert') }}
        </button>
        <button
          class="button secondary"
          @click="dialog = 'directory'"
        >
          {{ t('projects.pickDirectory') }}
        </button>
        <button
          class="button secondary"
          @click="dialog = 'kill'"
        >
          kill_session
        </button>
      </div>
      <p role="status">{{ last }}</p>
    </template>
    <ActionDialog
      v-if="question"
      :request="question"
    />
    <DirectoryPicker
      v-if="dialog === 'directory'"
      initial="/demo"
      @select="pick"
      @close="dialog = ''"
    />
    <KillSessionDialog
      v-if="dialog === 'kill'"
      commands="exec db_kill_session(210,42);"
      @close="dialog = ''"
    />
  </div>
</template>
<style scoped>
.samples {
  padding: 20px;
}
.line,
label {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.line {
  gap: 12px;
  margin: 0 0 18px;
}
.blocks,
.icons {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr));
  gap: 14px;
}
section,
.icons button {
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 18px;
}
h2 {
  font-size: 1rem;
  margin: 0 0 18px;
}
.line:last-child {
  margin: 18px 0 0;
}
.icons {
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 6px;
}
.icons button {
  flex-direction: column;
  font-size: 0.75rem;
  overflow-wrap: anywhere;
  gap: 10px;
  padding: 14px 5px;
}
.icons button:hover,
.icons button[aria-pressed='true'] {
  color: var(--green);
  border-color: currentColor;
}
.field {
  align-items: stretch;
}
textarea,
select,
input[type='search'] {
  padding: 7px 10px;
}
kbd {
  padding: 4px 7px;
  border: 1px solid var(--line);
  border-radius: 4px;
}
</style>
