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
