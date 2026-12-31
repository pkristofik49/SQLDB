<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { api } from '../api';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({ savedUser: Object, saving: Boolean });
const emit = defineEmits(['error']);
const draft = defineModel({ type: String, required: true });
const visible = ref(false);
const preview = ref(null);
const loading = ref(false);
const label = computed(() =>
  t(visible.value ? 'connection.hidePassword' : 'connection.showPassword'),
);
let pending;

function hide() {
  pending?.abort();
  pending = null;
  loading.value = false;
  preview.value = null;
  visible.value = false;
}
function edit(event) {
  if (loading.value) hide();
  // Only edits belong to the save request, never the saved preview.
  preview.value = null;
  draft.value = event.target.value;
}
async function toggle() {
  if (visible.value) return hide();
  const user = props.savedUser;
  if (draft.value || !user) {
    visible.value = true;
    return;
  }
  const controller = new AbortController();
  pending = controller;
  loading.value = true;
  try {
    const path = `/databases/${user.databaseId}/users/${user.id}`;
    const { proxies, ...target } = user;
    const result = await api(path + '/reveal-password', {
      method: 'POST',
      body: target,
      signal: controller.signal,
    });
    if (pending !== controller) return;
    preview.value = result.password;
    visible.value = true;
  } catch (error) {
    if (pending === controller) emit('error', error.message);
  } finally {
    if (pending === controller) {
      pending = null;
      loading.value = false;
    }
  }
}
watch([() => props.savedUser, () => props.saving], hide);
onBeforeUnmount(hide);
</script>

<template>
  <div class="field">
    <label for="user-password">{{ t('connection.password') }}</label>
    <div class="user-password">
      <input
        id="user-password"
        :value="preview ?? draft"
        :type="visible ? 'text' : 'password'"
        autocomplete="new-password"
        autocapitalize="off"
        spellcheck="false"
        maxlength="10000"
        :required="!savedUser"
        :placeholder="savedUser && !visible ? '••••••••' : ''"
        :title="savedUser && !draft ? t('connection.passwordKeep') : null"
        @input="edit"
      />
      <button
        type="button"
        class="icon-button"
        :title="label"
        :aria-label="label"
        :disabled="saving || loading"
        @mousedown.prevent
        @click="toggle"
      >
        <Icon
          :name="loading ? 'LoaderCircle' : visible ? 'Eye' : 'EyeOff'"
          :size="17"
        />
      </button>
    </div>
  </div>
</template>

<style scoped>
.user-password {
  position: relative;
}
.field .user-password input {
  padding-right: 36px;
}
.user-password input::-ms-reveal {
  display: none;
}
.user-password button {
  position: absolute;
  right: 3px;
  top: 50%;
  transform: translateY(-50%);
}
</style>
