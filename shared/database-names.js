function nameKey(name) {
  return name.trim().normalize('NFC').toLocaleLowerCase('cs');
}

export function databaseNameTaken(databases, name, previous) {
  const key = nameKey(name);
  if (previous && key === nameKey(previous.name)) return false;
  return databases.some((item) => nameKey(item.name) === key);
}

export function cloneDatabaseName(databases, name) {
  const used = new Set(databases.map((item) => nameKey(item.name)));
  const base = name.trim().replace(/\s+\(\d+\)$/, '');
  for (let n = 1; ; n++) {
    const suffix = ' (' + n + ')';
    const prefix = base
      .slice(0, 80 - suffix.length)
      .replace(/[\uD800-\uDBFF]$/, '');
    const candidate = prefix.trimEnd() + suffix;
    if (!used.has(nameKey(candidate))) return candidate;
  }
}
