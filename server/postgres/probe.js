import { probe } from '../network-probe.js';
export function testConnection(profile, execute) {
  const { host, port } = profile;
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('PG')) delete env[key];
  env.PGPASSFILE = process.platform === 'win32' ? 'NUL' : '/dev/null';
  const args = ['-h', host, '-p', String(port), '-t', '4'];
  return probe('pg_isready', args, env, () => [profile], execute);
}
