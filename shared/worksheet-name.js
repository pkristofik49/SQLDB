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

export function worksheetFolders(profile) {
  if (!profile) return [];
  const database = profile.databaseName || profile.name;
  const user = profile.username || profile.userLabel || 'SQLite';
  const account = profile.proxySchema
    ? user + '[' + profile.proxySchema + ']'
    : user;
  return [database, account].map((value) => {
    const name = part(value).replace(/[.]+$/, '_');
    return reserved.test(name + '.') || name.startsWith('.')
      ? '_' + name
      : name;
  });
}

export function validTitle(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name === name.trim() &&
    !/[<>:"/\\|?*\x00-\x1f]/.test(name) &&
    !name.startsWith('.') &&
    !name.endsWith('.') &&
    !reserved.test(name + '.') &&
    encoder.encode(name).length <= 180
  );
}

export const sqlExtensions = new Set(
  'sql pls plsql pks pkb pkg fnc prc trg tps tpb ddl dml vw tab spc bdy'.split(
    ' ',
  ),
);

export function isSqlFile(name) {
  return sqlExtensions.has(name.split('.').pop().toLowerCase());
}

export function worksheetTitle(doc) {
  if (doc.fileName) return doc.fileName.replace(/\.[^.]+$/, '');
  if (doc.file?.endsWith('.sql')) return doc.file.slice(0, -4);
  return 'sqleditor_1';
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
