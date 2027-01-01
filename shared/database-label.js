export const defaultDatabaseLabel =
  '(DATABASE_CATEGORY) DATABASE_NAME (DATABASE_LOCATION)';
export const labelKeywords = [
  'DATABASE_CATEGORY',
  'DATABASE_NAME',
  'DATABASE_LOCATION',
];

export function validDatabaseLabel(value) {
  return (
    typeof value === 'string' &&
    value.length <= 256 &&
    value.includes('DATABASE_NAME') &&
    !/[\0\r\n]/.test(value)
  );
}

// Remove empty fields before inserting values so names remain literal.
const keyword = /DATABASE_(CATEGORY|NAME|LOCATION)/g;
const emptyField = /\(\s*\0\s*\)|\[\s*\0\s*\]|\{\s*\0\s*\}|\0/g;
const divider = /\s*[-–—·:|/,]+\s*/;
const before = new RegExp(divider.source + '$');
const after = new RegExp('^' + divider.source);

export function databaseLabel(template, name, category, location) {
  const fields = {
    DATABASE_CATEGORY: category,
    DATABASE_NAME: name,
    DATABASE_LOCATION: location,
  };
  const pattern = template ?? defaultDatabaseLabel;
  const parts = pattern
    .replace(keyword, (key) => (fields[key] ? key : '\0'))
    .split(emptyField);
  let text = parts.shift() ?? '';
  for (const part of parts) {
    if (before.test(text)) text = text.replace(before, '') + part;
    else text += part.replace(after, '');
  }
  return text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(keyword, (key) => fields[key]);
}
