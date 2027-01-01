<script setup>
import { ref, nextTick, computed } from 'vue';
import { api } from '../../api';
import { messageText, t } from '../../preferences';

const dialog = ref(null);
const account = ref(null);
const stage = ref('');
const warning = ref('');
const current = ref('');
const useSaved = computed(
  () => !!account.value?.hasSavedPassword && !current.value,
);
const replacement = ref('');
const confirmation = ref('');
const busy = ref(false);
const error = ref('');
let changed;
let queue = Promise.resolve();

function key(user) {
  const id = user.credentialId ?? user.id;
  return 'sqldb-expiry-' + JSON.stringify([user.databaseId, id, user.username]);
}
function clear() {
  current.value = replacement.value = confirmation.value = '';
  error.value = '';
}
function show(user, notice, onChange) {
  // Several connections can be restored at once.
  queue = queue.then(async () => {
    if (notice) {
      try {
        if (localStorage.getItem(key(user)) === new Date().toDateString())
          return;
      } catch {}
    }
    account.value = user;
    changed = onChange;
    stage.value = notice ? 'warning' : 'form';
    warning.value = notice;
    await nextTick();
    if (!dialog.value) return;
    await new Promise((resolve) => {
      dialog.value.addEventListener('close', resolve, { once: true });
      dialog.value.showModal();
    });
    clear();
    changed = null;
    account.value = null;
    stage.value = '';
  });
  return queue;
}
defineExpose({ show });
function later() {
  try {
    localStorage.setItem(key(account.value), new Date().toDateString());
  } catch {}
  dialog.value.close();
}
async function submit() {
  if (busy.value) return;
  if (replacement.value !== confirmation.value) {
    error.value = t('passwordChange.mismatch');
    return;
  }
  if (current.value === replacement.value) {
    error.value = t('passwordChange.same');
    return;
  }
  busy.value = true;
  error.value = '';
  const { proxies, ...target } = account.value;
  try {
    const result = await api('/connections/' + target.id + '/change-password', {
      method: 'POST',
      body: {
        target,
        ...(useSaved.value
          ? { useSavedPassword: true }
          : { password: current.value }),
        newPassword: replacement.value,
      },
    });
    stage.value = result.storageFailed ? 'storage' : 'success';
    changed?.(replacement.value);
    clear();
    try {
      localStorage.removeItem(key(target));
    } catch {}
  } catch (e) {
    error.value = messageText(e.message);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="modal oracle-password"
    :aria-label="
      t(stage === 'warning' ? 'passwordChange.expiry' : 'passwordChange.title')
    "
    @cancel.prevent="!busy && dialog.close()"
  >
    <template v-if="account">
      <h2>
        {{
          t(
            stage === 'warning'
              ? 'passwordChange.expiry'
              : 'passwordChange.title',
          )
        }}
      </h2>
      <p class="account">{{ account.databaseName }} · {{ account.username }}</p>
      <template v-if="stage === 'warning'">
        <p>{{ warning }}</p>
        <p>{{ t('passwordChange.ask') }}</p>
        <footer class="modal-footer choices">
          <button
            class="button secondary"
            autofocus
            @click="dialog.close()"
          >
            {{ t('passwordChange.continue') }}
          </button>
          <button
            class="button secondary"
            @click="later"
          >
            {{ t('passwordChange.later') }}
          </button>
          <button
            class="button primary"
            @click="stage = 'form'"
          >
            {{ t('passwordChange.title') }}
          </button>
        </footer>
      </template>
      <form
        v-else-if="stage === 'form'"
        @submit.prevent="submit"
      >
        <label class="field"
          >{{ t('passwordChange.current') }}
          <input
            v-model="current"
            type="password"
            :placeholder="account.hasSavedPassword ? '••••••••' : undefined"
            :required="!account.hasSavedPassword"
            :autofocus="!account.hasSavedPassword"
            maxlength="10000"
            :disabled="busy"
            autocomplete="current-password"
          />
        </label>
        <label class="field"
          >{{ t('passwordChange.new') }}
          <input
            v-model="replacement"
            :autofocus="account.hasSavedPassword"
            type="password"
            required
            maxlength="10000"
            :disabled="busy"
            autocomplete="new-password"
          />
        </label>
        <label class="field"
          >{{ t('passwordChange.confirm') }}
          <input
            v-model="confirmation"
            type="password"
            required
            maxlength="10000"
            :disabled="busy"
            autocomplete="new-password"
          />
        </label>
        <p class="field-help">{{ t('passwordChange.immediate') }}</p>
        <p
          v-if="error"
          class="error-message"
          role="alert"
        >
          {{ error }}
        </p>
        <footer class="modal-footer">
          <button
            type="button"
            class="button secondary"
            :disabled="busy"
            @click="dialog.close()"
          >
            {{ t('common.cancel') }}
          </button>
          <button
            class="button primary"
            :disabled="busy"
          >
            {{ t('passwordChange.title') }}
          </button>
        </footer>
      </form>
      <template v-else>
        <p role="status">
          {{
            t(
              stage === 'storage'
                ? 'passwordChange.storage'
                : 'passwordChange.success',
            )
          }}
        </p>
        <footer class="modal-footer">
          <button
            class="button primary"
            @click="dialog.close()"
          >
            {{ t('common.close') }}
          </button>
        </footer>
      </template>
    </template>
  </dialog>
</template>
<style scoped>
.oracle-password {
  overflow-wrap: anywhere;
}
.oracle-password .account {
  color: var(--green);
  margin: 12px 0;
}
.oracle-password:has(.choices) {
  width: fit-content;
  min-width: min(490px, 100vw - 32px);
}
.oracle-password:has(.choices) p {
  max-width: 56ch;
}
@media (max-width: 660px) {
  .choices {
    display: grid;
    grid-template-columns: 1fr;
  }
}
</style>
