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
  const settingsKey = (profile, object) =>
    profile?.type === 'oracle' && object
      ? [globalKey, 'oracle', profile.id, object.type].join(':')
      : globalKey;
  const key = computed(() => settingsKey(active.value, selected.value));
  const definitionSettings = ref(null);
  watch(
    key,
    (name) => {
      definitionSettings.value =
        read(name) ?? (name !== globalKey ? read(globalKey) : null);
    },
    { immediate: true, flush: 'sync' },
  );

  function saveDefinitionSettings(value, profile, object) {
    const name = settingsKey(profile, object);
    const settings = normalizeDefinitionOptions(value);
    if (name === key.value) definitionSettings.value = settings;
    try {
      localStorage.setItem(name, JSON.stringify(settings));
    } catch {}
  }
  function optionsForDefinition(
    dialect,
    type,
    value = definitionSettings.value,
  ) {
    let keys = definitionCapabilities(dialect, type);
    if (!value || !keys.length) return undefined;
    if (dialect === 'oracle' && value.transforms)
      keys = keys.filter(isOracleOption);
    return Object.fromEntries(keys.map((key) => [key, value[key]]));
  }
  return { definitionSettings, saveDefinitionSettings, optionsForDefinition };
}

export function isOracleOption(key) {
  return ['transforms', 'includeIndexes', 'includeComments'].includes(key);
}
