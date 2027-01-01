// SQLite owns the integer keys. Routes and Vue continue to use strings.
const references = [
  'databaseId',
  'parentUserId',
  'groupId',
  'categoryId',
  'locationId',
];

export function serializeProfile(profile) {
  const { id, ...data } = profile;
  for (const key of references) {
    if (data[key] == null) continue;
    const value = Number(data[key]);
    if (!Number.isSafeInteger(value) || value <= 0)
      throw new Error('Invalid profile reference');
    data[key] = value;
  }
  return JSON.stringify(data);
}

export function deserializeProfile(row) {
  if (!row) return null;
  const data = JSON.parse(row.profile);
  for (const key of references)
    if (data[key] != null) data[key] = String(data[key]);
  return { ...data, id: row.alias ?? String(row.id) };
}

export function createProfileIds(db) {
  const find = db.prepare('SELECT id FROM connections WHERE alias=?');
  function connectionKey(id) {
    if (id === 'demo-sqlite') return find.get(id)?.id ?? null;
    return /^[1-9]\d*$/.test(id) ? id : null;
  }
  function writeConnection(profile) {
    const alias = profile.id === 'demo-sqlite' ? profile.id : null;
    const id = connectionKey(profile.id);
    if (profile.id != null && !alias && id == null)
      throw new Error('Invalid connection ID');
    const row = db
      .prepare(
        `
      INSERT INTO connections (id, alias, profile) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET profile=excluded.profile
      RETURNING id
    `,
      )
      .get(id, alias, serializeProfile(profile));
    return { ...profile, id: alias ?? String(row.id) };
  }
  return { connectionKey, writeConnection };
}
