import { t } from './preferences';
import { startCall } from './network-history.js';
import { demoMode } from '../demo/mode.js';
export async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  const finish = startCall(path, options.method, options.body, headers);
  let response;
  try {
    const request = demoMode
      ? (await import('../demo/fixtures.js')).demoRequest
      : fetch;
    response = await request(`/api${path}`, {
      ...options,
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch (cause) {
    finish(0, { error: cause.name });
    throw new Error(t('error.serverUnavailable'));
  }
  const data = await response.json().catch(() => ({}));
  finish(response.status, data, response.headers);
  if (!response.ok) {
    const error = new Error(
      data.error || t('error.http', { status: response.status }),
    );
    error.status = response.status;
    error.affected = data.affected;
    error.transactionActive = data.transactionActive;
    error.dbmsOutput = data.dbmsOutput;
    throw error;
  }
  return data;
}
