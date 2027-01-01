export const outputDefaults = {
  outputRows: 20000,
  outputLength: 2000000,
  outputBatch: 100,
};

export function outputOptions(settings) {
  const { outputRows, outputLength, outputBatch } = outputDefaults;
  return {
    outputRows: settings?.outputRows ?? outputRows,
    outputLength: settings?.outputLength ?? outputLength,
    outputBatch: settings?.outputBatch ?? outputBatch,
  };
}

export function outputRange(key) {
  // GET_LINES reserves up to 32767 bytes for each entry in the batch.
  return key === 'outputBatch'
    ? { min: 1, max: 1000 }
    : { min: 0, max: 2147483647 };
}

// Bound both the worker response and the combined output of an F9 script.
export function emptyOutput() {
  return { lines: [], length: 0, truncated: false, error: '' };
}

export function appendOutput(output, batch, options) {
  if (!batch) return;
  output.error ||= batch.error || '';
  if (output.truncated) return;
  const { outputRows, outputLength } = outputOptions(options);
  for (const value of batch.lines) {
    const line = value ?? '';
    if (
      (outputRows > 0 && output.lines.length >= outputRows) ||
      (outputLength > 0 && output.length + line.length > outputLength)
    ) {
      output.truncated = true;
      return;
    }
    output.lines.push(line);
    output.length += line.length;
  }
  output.truncated = !!batch.truncated;
}
