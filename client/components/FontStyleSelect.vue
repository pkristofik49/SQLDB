<script setup>
import { fontFace, fontStyles } from '../../shared/font-styles';
import { t } from '../preferences';

const model = defineModel({ type: String, required: true });
</script>

<template>
  <select
    v-model="model"
    :style="fontFace(model)"
  >
    <option
      v-for="style in fontStyles"
      :key="style"
      :value="style"
      :style="fontFace(style)"
    >
      {{ t(`font.${style}`) }}
    </option>
  </select>
</template>
