<script setup>
import { computed } from 'vue';
import { highlightSql } from '../sql-highlight';

const props = defineProps({
  sql: { type: String, default: '' },
  databaseType: String,
});
const html = computed(() => highlightSql(props.sql, props.databaseType));
</script>

<template>
  <code
    class="sql-code"
    v-html="html"
  ></code>
</template>
