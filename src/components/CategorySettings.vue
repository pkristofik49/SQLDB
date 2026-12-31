<script setup>
import { nextTick, ref } from 'vue';
import { api } from '../api';
import { t, messageText } from '../preferences';
import Icon from './AppIcon.vue';

const categories = defineModel({ type: Array });
const saving = defineModel('saving', { type: Boolean });
const name = ref('');
const field = ref(null);
const editing = ref(null);
const error = ref('');

async function edit(item = null) {
  editing.value = item;
  name.value = item?.name ?? '';
  error.value = '';
  await nextTick();
  field.value?.select();
}
async function change(method, item) {
  if (saving.value) return;
  if (method === 'DELETE' && !confirm(t('categories.confirm', item))) return;
  saving.value = true;
  error.value = '';
  try {
    const path = '/settings/database-categories' + (item ? '/' + item.id : '');
    categories.value = await api(path, {
      method,
      body: method === 'DELETE' ? undefined : { name: name.value },
    });
    if (method !== 'DELETE' || editing.value?.id === item.id) await edit();
  } catch (e) {
    error.value = messageText(e.message);
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <div class="categories">
    <form @submit.prevent="change(editing ? 'PUT' : 'POST', editing)">
      <input
        ref="field"
        v-model="name"
        required
        maxlength="80"
        :disabled="saving"
        :aria-label="t('categories.name')"
        :placeholder="t('categories.name')"
      />
      <button
        class="button primary"
        :disabled="saving || !name.trim()"
      >
        <Icon
          :name="editing ? 'Check' : 'Plus'"
          :size="15"
        />
        {{ editing ? t('categories.save') : t('categories.add') }}
      </button>
      <button
        v-if="editing"
        type="button"
        class="button secondary"
        :disabled="saving"
        @click="edit()"
      >
        {{ t('common.cancel') }}
      </button>
    </form>
    <p
      v-if="error"
      role="alert"
      class="error-message"
    >
      {{ error }}
    </p>
    <ul>
      <li
        v-for="item in categories"
        :key="item.id"
      >
        <strong>{{ item.name }}</strong>
        <button
          class="icon-button"
          :title="t('categories.rename', item)"
          :aria-label="t('categories.rename', item)"
          :disabled="saving"
          @click="edit(item)"
        >
          <Icon
            name="Pencil"
            :size="16"
          />
        </button>
        <button
          class="icon-button danger-hover"
          :title="t('categories.delete', item)"
          :aria-label="t('categories.delete', item)"
          :disabled="saving"
          @click="change('DELETE', item)"
        >
          <Icon
            name="Trash2"
            :size="16"
          />
        </button>
      </li>
    </ul>
  </div>
</template>
<style scoped>
.categories {
  max-width: 580px;
}
.categories form,
li {
  display: flex;
  align-items: center;
  gap: 8px;
}
.categories form {
  flex-wrap: wrap;
  margin-top: 0;
}
input {
  flex: 1 1 160px;
  min-width: 0;
  height: 36px;
}
ul {
  padding: 0;
  margin-top: 20px;
}
li {
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
  font-size: 0.875rem;
}
strong {
  flex: 1;
  overflow-wrap: anywhere;
}
</style>
