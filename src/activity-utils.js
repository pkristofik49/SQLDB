export function activityRows(entry, locale) {
  if (entry?.rowCount == null) return '';
  const count = entry.rowCount.toLocaleString(locale);
  return entry.moreRows ? '>' + count : count;
}

export function matchesActivity(entry, search, source) {
  if (source !== 'all' && entry.source !== source) return false;
  const term = search.trim().toLowerCase();
  if (!term) return true;
  const text = `${entry.sql}\n${JSON.stringify(entry.binds ?? [])}`;
  return text.toLowerCase().includes(term);
}

export function activitySource(entry) {
  if (entry.sources?.length > 1) return 'activity.mixed';
  const source = entry.sources?.[0] ?? entry.source;
  return source === 'user' ? 'activity.user' : 'activity.internal';
}
