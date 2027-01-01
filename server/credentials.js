import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { translate } from '../shared/i18n.js';
import { connectionIdentity } from '../shared/database-engines.js';

export function createCredentialVault(directory) {
  const filename = resolve(directory, 'credentials.key');
  function key(create = false) {
    try {
      return readFileSync(filename);
    } catch (error) {
      if (!create || error.code !== 'ENOENT') throw error;
      try {
        writeFileSync(filename, randomBytes(32), { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
      return readFileSync(filename);
    }
  }
  return {
    encrypt(id, password, allowCreate) {
      try {
        const iv = randomBytes(12),
          cipher = createCipheriv('aes-256-gcm', key(allowCreate), iv, {
            authTagLength: 16,
          });
        cipher.setAAD(Buffer.from(id, 'utf8'));
        const data = Buffer.concat([
          cipher.update(password, 'utf8'),
          cipher.final(),
        ]);
        return JSON.stringify({
          v: 1,
          iv: iv.toString('base64'),
          tag: cipher.getAuthTag().toString('base64'),
          data: data.toString('base64'),
        });
      } catch {
        throw new Error(translate('cs', 'error.passwordStorage'));
      }
    },
    decrypt(id, payload) {
      try {
        const value = JSON.parse(payload);
        if (value.v !== 1) throw new Error('Unsupported credential format');
        const decipher = createDecipheriv(
          'aes-256-gcm',
          key(),
          Buffer.from(value.iv, 'base64'),
          { authTagLength: 16 },
        );
        decipher.setAAD(Buffer.from(id, 'utf8'));
        decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
        return Buffer.concat([
          decipher.update(Buffer.from(value.data, 'base64')),
          decipher.final(),
        ]).toString('utf8');
      } catch {
        throw new Error(translate('cs', 'error.savedPasswordUnavailable'));
      }
    },
  };
}

export function sameCredentialTarget(left, right) {
  return (
    left &&
    right &&
    [
      'type',
      'host',
      'port',
      'database',
      'username',
      'ssl',
      'proxySchema',
      'parentUserId',
    ].every((key) => left[key] === right[key]) &&
    JSON.stringify(connectionIdentity(left)) ===
      JSON.stringify(connectionIdentity(right))
  );
}

export function validateCredentialOptions(input) {
  if (
    (input.savePassword !== undefined &&
      typeof input.savePassword !== 'boolean') ||
    (input.password !== undefined &&
      (typeof input.password !== 'string' || input.password.length > 10000))
  ) {
    const error = new Error(translate('cs', 'error.passwordOptions'));
    error.status = 400;
    throw error;
  }
  return { savePassword: input.savePassword, password: input.password };
}
