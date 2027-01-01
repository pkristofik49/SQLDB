const scalar = (value) => {
  if (typeof value === 'bigint')
    return value <= BigInt(Number.MAX_SAFE_INTEGER) &&
      value >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  if (value instanceof Uint8Array)
    return { $sqldbBlob: Buffer.from(value).toString('hex').toUpperCase() };
  if (value instanceof Date) return value.toISOString();
  return value;
};
export const normalize = (result) => ({
  ...result,
  rows: result.rows.map((row) => row.map(scalar)),
});

export function leadingSql(sql) {
  return sql.replace(/^(?:[\s;]|--[^\r\n]*(?:\r?\n|$)|\/\*[\s\S]*?\*\/)+/, '');
}
