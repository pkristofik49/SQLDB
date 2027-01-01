<script setup>
import { capabilities } from '../../shared/database-engines';
import { onMounted, ref } from 'vue';
import { api } from '../api';
import { databaseAddress } from '../connection-tree';
import { messageText, t } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({
  profile: { type: Object, required: true },
  user: Boolean,
  password: String,
  savedUserId: String,
});
const emit = defineEmits(['close']);
const dialog = ref(null);
const username = ref(props.user ? props.profile.username : '');
const password = ref('');
const prompt = ref(
  capabilities[props.profile.type]?.credentials &&
    (!props.user || (!props.password && !props.savedUserId)),
);
const busy = ref(false);
const success = ref(false);
const error = ref('');

async function run() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  const { users, proxies, ...profile } = props.profile;
  const body = { ...profile, username: username.value };
  if (prompt.value) body.password = password.value;
  else if (props.password) body.password = props.password;
  else if (props.savedUserId) body.savedUserId = props.savedUserId;
  try {
    await api('/connections/test', { method: 'POST', body });
    success.value = true;
  } catch (e) {
    error.value = e.message;
    if (capabilities[props.profile.type]?.credentials) prompt.value = true;
  } finally {
    password.value = '';
    busy.value = false;
  }
}
onMounted(() => {
  dialog.value.showModal();
  if (!prompt.value) run();
});
</script>
<template>
  <dialog
    ref="dialog"
    class="modal password-modal connection-settings"
    aria-labelledby="test-title"
    @cancel.prevent="!busy && emit('close')"
    @click.self="!busy && emit('close')"
  >
    <header class="modal-heading">
      <Icon
        name="Plug"
        :size="20"
      />
      <h2 id="test-title">{{ t('connection.test') }}</h2>
    </header>
    <p class="muted">
      {{ user && username ? username + '@' : '' }}{{ databaseAddress(profile) }}
    </p>
    <form @submit.prevent="run">
      <template v-if="prompt && !success">
        <label
          v-if="!user"
          class="field"
        >
          {{ t('connection.username') }}
          <input
            v-model="username"
            :disabled="busy"
            autocomplete="off"
            required
            autofocus
          />
        </label>
        <label class="field">
          {{ t('connection.password') }}
          <input
            v-model="password"
            :disabled="busy"
            type="password"
            autocomplete="off"
            maxlength="10000"
            :autofocus="user"
          />
        </label>
        <p class="field-help">{{ t('connection.testCredentials') }}</p>
      </template>
      <p
        v-if="busy"
        role="status"
      >
        {{ t('connection.testing') }}
      </p>
      <p
        v-else-if="success"
        class="success"
        role="status"
      >
        <Icon
          name="CircleCheck"
          :size="18"
        />
        {{ t('connection.testSuccess') }}
      </p>
      <p
        v-else-if="error"
        class="error-message"
        role="alert"
      >
        {{ messageText(error) }}
      </p>
      <footer class="modal-footer">
        <button
          type="button"
          class="button secondary"
          :disabled="busy"
          @click="emit('close')"
        >
          {{ t('common.close') }}
        </button>
        <button
          v-if="prompt && !success"
          class="button primary"
          :disabled="busy"
        >
          {{ t('connection.test') }}
        </button>
      </footer>
    </form>
  </dialog>
</template>
<style scoped>
.success {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--green);
}
.error-message {
  overflow-wrap: anywhere;
}
</style>
