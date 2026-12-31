// Bound both the worker response and the combined output of an F9 script.
export function emptyOutput() {
  return { lines: [], length: 0, truncated: false, error: '' };
}

export function appendOutput(output, batch) {
  if (!batch) return;
  output.error ||= batch.error || '';
  if (output.truncated) return;
  for (const value of batch.lines) {
    const line = value ?? '';
    if (output.lines.length >= 20000 || output.length + line.length > 2000000) {
      output.truncated = true;
      return;
    }
    output.lines.push(line);
    output.length += line.length;
  }
  output.truncated = !!batch.truncated;
}
