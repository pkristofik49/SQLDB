import { ref } from 'vue';
import {
  normalizeDefinitionOptions,
  definitionCapabilities,
} from '../shared/definition-options.js';

export function useDefinitionSettings() {
  let saved = null;
  try {
    const raw = JSON.parse(localStorage.getItem('sqldb-definition-options'));
    if (raw) saved = normalizeDefinitionOptions(raw);
  } catch {}
  const definitionSettings = ref(saved);
  function saveDefinitionSettings(value) {
    definitionSettings.value = normalizeDefinitionOptions(value);
    try {
      localStorage.setItem(
        'sqldb-definition-options',
        JSON.stringify(definitionSettings.value),
      );
    } catch {}
  }
  function optionsForDefinition(dialect, type) {
    const keys = definitionCapabilities(dialect, type);
    if (!definitionSettings.value || !keys.length) return undefined;
    return Object.fromEntries(
      keys.map((key) => [key, definitionSettings.value[key]]),
    );
  }
  return { definitionSettings, saveDefinitionSettings, optionsForDefinition };
}
