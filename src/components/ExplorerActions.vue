<script setup>
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import Icon from './AppIcon.vue';
import { t, messageText } from '../preferences';
import { supportsAction, actionTargets } from '../../shared/object-actions';

const props = defineProps({
  tree: Object,
  states: Array,
  blocked: Function,
  separatePackages: Boolean,
});
const emit = defineEmits(['refresh', 'error']);
const rows = shallowRef([]);
// Match Ctrl+C, including filtered trees and branches animating closed.
function selected() {
  const selector = '.object-name[aria-pressed=true]:not([inert] *)';
  return Array.from(props.tree?.querySelectorAll(selector) ?? [], (row) => {
    const [schema, type, name] = JSON.parse(row.dataset.objectKey);
    return { schema, type, name, account: row.dataset.account };
  });
}
watch(
  () => props.tree,
  (tree, _, cleanup) => {
    rows.value = selected();
    if (!tree) return;
    const observer = new MutationObserver(() => {
      rows.value = selected();
    });
    observer.observe(tree, {
      subtree: true,
      childList: true,
      attributeFilter: [
        'aria-pressed',
        'inert',
        'data-account',
        'data-object-key',
      ],
    });
    cleanup(() => observer.disconnect());
  },
  { immediate: true },
);
const source = computed(() => {
  const ids = new Set(rows.value.map((row) => row.account));
  return (
    ids.size === 1 && props.states.find((s) => ids.has(String(s.profile.id)))
  );
});
function reason(action) {
  if (!rows.value.length) return 'explorer.selectFirst';
  if (!source.value) return 'explorer.oneAccount';
  if (source.value.profile.readOnly) return 'error.readOnly';
  if (rows.value.some((o) => !supportsAction(action, o.type)))
    return 'explorer.unsupported';
  return '';
}
const dialog = ref(null);
const plan = shallowRef(null);
const busy = ref(false);
const result = ref(null);
const error = ref('');
async function prepare(action) {
  rows.value = selected();
  if (reason(action) || props.blocked(source.value)) return;
  const state = source.value;
  const separatePackages = props.separatePackages;
  plan.value = {
    state,
    session: state.sessionId,
    action,
    separatePackages,
    objects: actionTargets(action, rows.value, separatePackages),
  };
  result.value = null;
  error.value = '';
  await nextTick();
  dialog.value?.showModal();
}
async function run() {
  const { state, session, objects, action, separatePackages } = plan.value;
  if (busy.value || result.value || error.value) return;
  if (state.sessionId !== session || props.blocked(state)) {
    error.value = t('explorer.blocked');
    return;
  }
  busy.value = true;
  state.exploring = true;
  try {
    result.value = await state.request('object-action', {
      method: 'POST',
      body: { objects, action, separatePackages, confirmed: action === 'drop' },
    });
  } catch (e) {
    error.value = messageText(e.message);
    if (e.status === 410) emit('error', e, session);
  } finally {
    state.exploring = false;
    busy.value = false;
    if (session === state.sessionId) emit('refresh');
  }
}
</script>
<template>
  <div
    class="explorer-actions"
    role="group"
    :aria-label="t('explorer.actions')"
  >
    <span
      v-for="action in ['compile', 'drop']"
      :key="action"
      :title="t(reason(action) || 'explorer.' + action)"
    >
      <button
        class="icon-button"
        :class="{ 'danger-hover': action === 'drop' }"
        :aria-label="t(`explorer.${action}`)"
        :disabled="!!reason(action) || !source || blocked(source)"
        @click="prepare(action)"
      >
        <Icon
          :name="action === 'compile' ? 'Hammer' : 'Trash2'"
          :size="15"
        />
      </button>
    </span>
    <small v-if="rows.length">{{
      t('explorer.count', { count: rows.length })
    }}</small>
  </div>
  <dialog
    ref="dialog"
    class="modal object-action"
    aria-labelledby="action-title"
    @cancel="busy && $event.preventDefault()"
  >
    <template v-if="plan">
      <h2 id="action-title">{{ t(`explorer.${plan.action}`) }}</h2>
      <strong>{{ plan.state.profile.name }}</strong>
      <p v-if="plan.action === 'drop'">{{ t('explorer.warning') }}</p>
      <p
        v-if="
          plan.action === 'drop' &&
          plan.objects.some((o) => ['PACKAGE', 'TYPE'].includes(o.type))
        "
      >
        {{ t('explorer.dropBody') }}
      </p>
      <ul>
        <li
          v-for="(item, index) in plan.objects"
          :key="index"
        >
          <code>{{ item.type }} {{ item.schema }}.{{ item.name }}</code>
          <span
            v-if="result?.results[index]?.error"
            class="error-text"
          >
            {{ messageText(result.results[index].error) }}
          </span>
          <span v-else-if="result">
            {{ result.results[index] ? '✓' : t('explorer.skipped') }}
          </span>
        </li>
      </ul>
      <p v-if="result?.backup">
        {{ t('explorer.backup') }} <code>{{ result.backup }}</code>
      </p>
      <p
        v-if="error"
        role="alert"
        class="error-message"
      >
        {{ error }}
      </p>
      <footer class="modal-footer">
        <button
          class="button subtle"
          :disabled="busy"
          @click="dialog.close()"
        >
          {{ result || error ? t('common.close') : t('common.cancel') }}
        </button>
        <button
          v-if="!result && !error"
          class="button primary"
          :class="{ destructive: plan.action === 'drop' }"
          :disabled="busy"
          @click="run"
        >
          <Icon
            v-if="busy"
            name="LoaderCircle"
            class="spinning"
            :size="15"
          />
          {{
            plan.action === 'drop'
              ? t('explorer.confirmDrop')
              : t('explorer.compile')
          }}
        </button>
      </footer>
    </template>
  </dialog>
</template>
<style scoped>
.explorer-actions {
  display: flex;
  align-items: center;
  gap: 3px;
  margin: 0 12px 4px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--line);
}
.explorer-actions small {
  margin-left: auto;
  color: var(--muted);
}
.object-action {
  overflow-wrap: anywhere;
  width: 560px;
}
.object-action ul {
  padding: 0;
  list-style: none;
  font-size: 0.84rem;
  max-height: 36vh;
  overflow: auto;
}
.object-action li {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  padding: 6px 0;
  border-bottom: 1px solid var(--line);
}
.object-action .button.destructive {
  background: #af2835;
  color: white;
}
</style>
