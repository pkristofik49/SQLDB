export async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new Error('Server není dostupný. Zkontrolujte připojení a spuštění SQLDB serveru.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Požadavek selhal (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return data;
}
