<script setup>
import { ref, onMounted } from 'vue';
import { cellText, isBlob } from '../utils';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

defineProps({ cell: Object });
defineEmits(['close']);
const dialog = ref(null);
onMounted(() => dialog.value.showModal());
</script>
<template>
  <dialog
    ref="dialog"
    class="modal lob-dialog"
    aria-labelledby="lob-heading"
    @close="$emit('close')"
  >
    <header class="modal-heading">
      <h2 id="lob-heading">
        {{ cell.name }} · {{ isBlob(cell.value) ? 'BLOB · HEX' : 'CLOB' }}
      </h2>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        @click="dialog.close()"
      >
        <Icon
          name="X"
          :size="18"
        />
      </button>
    </header>
    <textarea
      readonly
      spellcheck="false"
      aria-labelledby="lob-heading"
      :value="cellText(cell.value)"
    ></textarea>
  </dialog>
</template>
<style scoped>
.modal.lob-dialog {
  width: 960px;
  padding: 18px;
}
h2 {
  overflow-wrap: anywhere;
}
textarea {
  display: block;
  width: 100%;
  height: 65dvh;
  resize: none;
  padding: 12px;
  font: var(--sql-font-size) / var(--sql-leading, 1.5) var(--mono);
  overflow-wrap: anywhere;
}
</style>
