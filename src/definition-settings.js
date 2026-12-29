import { computed, ref, watch } from 'vue';
import {
  normalizeDefinitionOptions,
  definitionCapabilities,
} from '../shared/definition-options.js';

const globalKey = 'sqldb-definition-options';
function read(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key));
    if (raw) return normalizeDefinitionOptions(raw);
  } catch {}
  return null;
}

export function useDefinitionSettings(active, selected) {
  const key = computed(() =>
    active.value?.type === 'oracle' && selected.value
      ? [globalKey, 'oracle', active.value.id, selected.value.type].join(':')
      : globalKey,
  );
  const definitionSettings = ref(null);
  watch(
    key,
    (name) => {
      definitionSettings.value =
        read(name) ?? (name !== globalKey ? read(globalKey) : null);
    },
    { immediate: true, flush: 'sync' },
  );

  function saveDefinitionSettings(value) {
    definitionSettings.value = normalizeDefinitionOptions(value);
    try {
      localStorage.setItem(key.value, JSON.stringify(definitionSettings.value));
    } catch {}
  }
  function optionsForDefinition(dialect, type) {
    let keys = definitionCapabilities(dialect, type);
    if (!definitionSettings.value || !keys.length) return undefined;
    if (dialect === 'oracle' && definitionSettings.value.transforms)
      keys = keys.filter(isOracleOption);
    return Object.fromEntries(
      keys.map((key) => [key, definitionSettings.value[key]]),
    );
  }
  return { definitionSettings, saveDefinitionSettings, optionsForDefinition };
}

export function isOracleOption(key) {
  return ['transforms', 'includeIndexes', 'includeComments'].includes(key);
}
