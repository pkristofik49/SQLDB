import { t } from './preferences';
export async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new Error(t('error.serverUnavailable'));
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      data.error || t('error.http', { status: response.status }),
    );
    error.status = response.status;
    error.transactionActive = data.transactionActive;
    error.dbmsOutput = data.dbmsOutput;
    throw error;
  }
  return data;
}
