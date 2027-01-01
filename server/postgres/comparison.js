export function normalize(type, definition, options) {
  if (type !== 'SEQUENCE') return definition;
  const [sequence] = JSON.parse(definition);
  if (!sequence) return null;
  if (options?.sequence?.compareCurrent !== true) delete sequence.last_value;
  if (options?.sequence?.compareMin === false) delete sequence.min_value;
  if (options?.ignoreSchema) delete sequence.schemaname;
  return JSON.stringify(sequence, null, 2);
}
