import { adapterFor } from './adapters.js';
import { capabilities } from '../shared/database-engines.js';

export { databaseNames } from '../shared/database-engines.js';

export function connectionTree(catalog, connections) {
  const groups = new Map(
    catalog.map((item) => [item.id, { ...item, users: [] }]),
  );
  for (const profile of connections) {
    if (profile.parentUserId) continue;
    const id = profile.databaseId || `legacy-${profile.id}`;
    if (!groups.has(id)) groups.set(id, { ...profile, id, users: [] });
    groups.get(id).users.push({
      ...profile,
      proxies: connections.filter((item) => item.parentUserId === profile.id),
    });
  }
  return [...groups.values()];
}

export function accountLogin({ username, proxySchema }) {
  return proxySchema ? `${username}[${proxySchema}]` : username;
}

export function accountSuffix(profile) {
  const { type, userLabel, name } = profile;
  if (capabilities[type]?.credentials === false) {
    const access = userLabel || name;
    return access && access !== profile.databaseName ? ` · ${access}` : '';
  }
  const login = accountLogin(profile) || userLabel;
  return login ? ` · ${login}` : '';
}

export function projectAccountLabel(profile) {
  if (!profile.databaseName) return profile.name;
  return profile.databaseName + accountSuffix(profile);
}

export function parseProxySchemas(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function databaseAddress(profile) {
  return adapterFor(profile.type).connection.address(profile);
}

export function liveConnectionIds(database, states) {
  return database.users
    .flatMap((user) => [user, ...user.proxies])
    .map((account) => account.id)
    .filter((id) => states.get(id)?.sessionId);
}

export function userLabel(user) {
  return user.hierarchical ? user.userLabel : user.name;
}

export function databaseFolders(folders, groups, locale = 'cs') {
  const { compare } = new Intl.Collator(locale, {
    sensitivity: 'accent',
    numeric: true,
  });
  // Sort the sidebar without changing the active explorer or saved order.
  const databases = groups
    .map((db) => ({
      ...db,
      users: (db.users ?? [])
        .map((user) => ({
          ...user,
          proxies: [...user.proxies].sort((a, b) =>
            compare(a.proxySchema, b.proxySchema),
          ),
        }))
        .sort((a, b) => compare(userLabel(a), userLabel(b))),
    }))
    .sort((a, b) => compare(a.name, b.name));
  const known = new Set(folders.map((folder) => folder.id));
  return [
    ...folders.map((folder) => ({
      ...folder,
      databases: databases.filter((database) => database.groupId === folder.id),
    })),
    {
      id: null,
      databases: databases.filter(
        (database) => !database.groupId || !known.has(database.groupId),
      ),
    },
  ];
}
