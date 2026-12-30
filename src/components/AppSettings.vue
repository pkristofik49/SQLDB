<script setup>
import { onMounted, ref } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

defineEmits(['close']);
const dialog = ref(null);
const example = ref(false);
onMounted(() => dialog.value.showModal());
</script>

<template>
  <dialog
    ref="dialog"
    class="modal app-settings"
    aria-labelledby="app-settings-title"
    @cancel.prevent="$emit('close')"
    @click.self="$emit('close')"
  >
    <header class="modal-heading">
      <Icon
        name="Settings"
        :size="21"
      />
      <h2 id="app-settings-title">{{ t('nav.settings') }}</h2>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        @click="$emit('close')"
      >
        <Icon
          name="X"
          :size="18"
        />
      </button>
    </header>
    <div class="settings-body">
      <nav :aria-label="t('nav.settings')">
        <button
          aria-current="true"
          @click="$refs.exampleInput.focus()"
        >
          <Icon
            name="Settings2"
            :size="16"
          />
          {{ t('settings.general') }}
        </button>
      </nav>
      <section>
        <h3>{{ t('settings.general') }}</h3>
        <label>
          {{ t('settings.example') }}
          <span class="switch">
            <input
              ref="exampleInput"
              v-model="example"
              type="checkbox"
              role="switch"
              aria-describedby="example-help"
            />
            <span></span>
          </span>
        </label>
        <p id="example-help">{{ t('settings.exampleHelp') }}</p>
      </section>
    </div>
    <footer class="modal-footer">
      <button
        class="button secondary"
        @click="$emit('close')"
      >
        {{ t('common.close') }}
      </button>
    </footer>
  </dialog>
</template>

<style scoped>
.app-settings {
  width: 760px;
  padding: 0;
}
.modal-heading {
  gap: 10px;
  padding: 16px 20px;
  margin: 0;
  border-bottom: 1px solid var(--line);
}
.modal-heading h2 {
  flex: 1;
  font-size: 1.25rem;
  margin: 0;
}
.settings-body {
  display: grid;
  grid-template-columns: minmax(100px, 28%) 1fr;
  min-height: min(320px, 50dvh);
}
nav {
  background: var(--panel);
  border-right: 1px solid var(--line);
  padding: 12px 8px;
}
nav button {
  width: 100%;
  justify-content: flex-start;
  border-radius: 6px;
  padding: 10px 8px;
  gap: 8px;
  font-size: 0.875rem;
  color: var(--green);
  background: color-mix(in srgb, var(--green) 12%, transparent);
}
section {
  padding: clamp(12px, 3vw, 26px);
}
h3 {
  font-size: 1.0625rem;
  margin: 0 0 20px;
}
label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.875rem;
  gap: 10px;
  cursor: pointer;
}
p {
  color: var(--muted);
  font-size: 0.8125rem;
  margin-top: 6px;
  line-height: 1.5;
}
.modal-footer {
  margin: 0;
  padding: 12px 20px;
}
@media (max-width: 500px) {
  nav button svg {
    display: none;
  }
}
</style>
