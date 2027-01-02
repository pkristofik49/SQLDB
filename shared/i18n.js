import cs from './locales/cs.json' with { type: 'json' };
import en from './locales/en.json' with { type: 'json' };

export const messages = { cs, en };
export function translate(locale, key, params = {}) {
  const text = messages[locale]?.[key] ?? cs[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (match, name) =>
    params[name] === undefined ? match : String(params[name]),
  );
}

// A running server can still send the original Czech directory errors.
const directoryErrors = {
  'groups.notFound': 'Skupina nebyla nalezena.',
  'groups.invalidName': 'Zadejte název skupiny o délce 1 až 80 znaků.',
  'groups.duplicate': 'Skupina s tímto názvem již existuje.',
};
const errorEntries = Object.keys(cs)
  .filter((key) => key.startsWith('error.'))
  .concat(Object.keys(directoryErrors))
  .flatMap((key) =>
    [...new Set([cs[key], en[key], directoryErrors[key]])]
      .filter(Boolean)
      .map((source) => ({ key, source })),
  )
  .sort((a, b) => b.source.length - a.source.length);
// History may contain app messages in either language.
// Database errors stay verbatim.
const exactMessages = new Map(
  Object.keys(cs)
    .filter((key) =>
      /^(projects|categories|locations|fileLocations)\./.test(key),
    )
    .flatMap((key) => [cs[key], en[key]].map((text) => [text, key])),
);
export function translateMessage(locale, message) {
  let text = String(message ?? '');
  const exactKey = exactMessages.get(text);
  if (exactKey) return translate(locale, exactKey);
  for (const { key, source } of errorEntries)
    if (source && text.includes(source))
      text = text.replaceAll(source, translate(locale, key));
  return text;
}
