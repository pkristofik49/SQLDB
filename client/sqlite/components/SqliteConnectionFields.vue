<script setup>
import { computed, nextTick, ref } from 'vue';
import { t } from '../../preferences';
import Icon from '../../components/AppIcon.vue';
import DirectoryPicker from '../../components/DirectoryPicker.vue';
const form = defineModel({ type: Object, required: true });
const createFile = defineModel('createFile', { type: Boolean });
const props = defineProps({ file: String, profile: Object });
const picking = ref(false);
const filenameInput = ref(null);
const fileLabel = computed(
  () => props.file && t(`connection.file.${props.file}`),
);
const fileDirectory = computed(() => {
  const path = form.value.filename.trim();
  return path.slice(
    0,
    Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1,
  );
});
function chooseDirectory(folder) {
  if (!createFile.value) {
    form.value.filename = folder;
    picking.value = false;
    return;
  }
  const name = form.value.filename.trim().slice(fileDirectory.value.length);
  const separator = folder.includes('\\') ? '\\' : '/';
  const prefix = folder.endsWith(separator) ? folder : folder + separator;
  form.value.filename = prefix + name;
  picking.value = false;
  nextTick(() => filenameInput.value?.focus());
}
defineExpose({ focus: () => filenameInput.value?.focus() });
</script>
<template>
  <div class="full-row">
    <label
      v-if="!profile"
      class="check-field"
    >
      <input
        v-model="createFile"
        type="checkbox"
      />
      {{ t('connection.createFile') }}
    </label>
    <div class="alias-row">
      <label class="field">
        {{ t('connection.filename') }}
        <input
          ref="filenameInput"
          v-model="form.filename"
          required
          maxlength="2000"
          spellcheck="false"
          placeholder="C:\Data\databaze.sqlite"
        />
      </label>
      <span
        v-if="file"
        class="file-state"
        :class="file"
        :aria-label="fileLabel"
        :title="fileLabel"
        role="img"
      >
        <Icon
          :name="
            file === 'valid'
              ? 'CircleCheck'
              : file === 'missing'
                ? 'CircleAlert'
                : 'OctagonX'
          "
          :size="18"
        />
      </span>
      <button
        type="button"
        class="button secondary compact"
        @click="picking = true"
      >
        <Icon
          name="FolderOpen"
          :size="16"
        />
        {{ t(createFile ? 'projects.pickDirectory' : 'connection.pickFile') }}
      </button>
    </div>
    <p
      v-if="file"
      :class="['field-help', 'file-state', file]"
      :role="file === 'valid' ? 'status' : 'alert'"
    >
      {{ fileLabel }}
    </p>
    <p
      v-else
      class="field-help"
    >
      {{
        t(createFile ? 'connection.createFileHelp' : 'connection.filenameHelp')
      }}
    </p>
  </div>
  <Teleport to="body">
    <DirectoryPicker
      v-if="picking"
      :files="!createFile"
      :initial="fileDirectory"
      @select="chooseDirectory"
      @close="picking = false"
    />
  </Teleport>
</template>
