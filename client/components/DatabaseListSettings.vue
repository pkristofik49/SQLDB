<script setup>
import { confirmAction } from '../dialog';
import { nextTick, ref } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';
import { draftId } from '../settings-draft';

const props = defineProps({
  list: { type: String, required: true },
  saving: Boolean,
  databases: Array,
});
const items = defineModel({ type: Array });
const label = (key, item = {}) => t(props.list + '.' + key, item);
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
function finish() {
  const value = name.value.trim();
  if (!value && !editing.value) return true;
  if (
    !value ||
    items.value.some(
      (entry) =>
        entry !== editing.value &&
        entry.name.toLowerCase() === value.toLowerCase(),
    )
  ) {
    error.value = label(value ? 'duplicate' : 'invalid');
    field.value?.focus();
    return false;
  }
  if (editing.value) editing.value.name = value;
  else items.value.push({ id: draftId(), name: value });
  edit();
  return true;
}
async function remove(item) {
  const field = props.list === 'categories' ? 'categoryId' : 'locationId';
  if (props.databases.some((db) => db[field] === item.id)) {
    error.value = label('used');
    return;
  }
  if (!(await confirmAction(label('confirm', item)))) return;
  items.value = items.value.filter((other) => other.id !== item.id);
  if (editing.value === item) edit();
}
defineExpose({ finish });
</script>
<template>
  <div class="categories">
    <form @submit.prevent="finish">
      <input
        ref="field"
        v-model="name"
        required
        maxlength="80"
        :disabled="saving"
        :aria-label="label('name')"
        :placeholder="label('name')"
      />
      <button
        class="button secondary"
        :disabled="saving || !name.trim()"
      >
        <Icon
          :name="editing ? 'Check' : 'Plus'"
          :size="15"
        />
        {{ editing ? t('settings.rename') : label('add') }}
      </button>
      <button
        v-if="editing"
        type="button"
        class="button secondary"
        :disabled="saving"
        @click="edit()"
      >
        {{ t('settings.cancelRename') }}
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
        v-for="item in items"
        :key="item.id"
      >
        <strong>{{ item.name }}</strong>
        <button
          class="icon-button"
          :title="label('rename', item)"
          :aria-label="label('rename', item)"
          :disabled="saving"
          @click="finish() && edit(item)"
        >
          <Icon
            name="Pencil"
            :size="16"
          />
        </button>
        <button
          class="icon-button danger-hover"
          :title="label('delete', item)"
          :aria-label="label('delete', item)"
          :disabled="saving"
          @click="remove(item)"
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
