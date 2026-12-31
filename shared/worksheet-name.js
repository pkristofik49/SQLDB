const encoder = new TextEncoder();
const unsafe = /[^\p{L}\p{M}\p{N}_.@#$·()[\]-]/gu;
const reserved = /^(con|prn|aux|nul|com\d|lpt\d)\./i;

function part(value) {
  const clean = value
    .normalize('NFC')
    .replace(unsafe, '_')
    .replace(/\.\.+/g, '_');
  let result = '';
  let bytes = 0;
  for (const char of clean) {
    bytes += encoder.encode(char).length;
    if (bytes > 76) break;
    result += char;
  }
  return result;
}

export function worksheetName(profile, order, date = new Date()) {
  const database = profile?.databaseName || profile?.name || 'unassigned';
  const user =
    profile?.username ||
    profile?.userLabel ||
    (profile?.type === 'sqlite' ? 'SQLite' : 'local');
  const account = profile?.proxySchema
    ? user + '[' + profile.proxySchema + ']'
    : user;
  let prefix = part(database) + '_' + part(account);
  if (reserved.test(prefix) || prefix.startsWith('.')) prefix = '_' + prefix;
  const pad = (n) => String(n).padStart(2, '0');
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()];
  const stamp = day.map(pad).join('') + '_' + time.map(pad).join('');
  return prefix + '_sqleditor_' + stamp + '_' + order + '.sql';
}

export function validWorksheetName(file) {
  return (
    typeof file === 'string' &&
    encoder.encode(file).length <= 200 &&
    !file.startsWith('.') &&
    !file.includes('..') &&
    !reserved.test(file) &&
    !file.match(unsafe) &&
    /_sqleditor_\d{8}_\d{6}_[1-9]\d{0,9}\.sql$/.test(file)
  );
}
