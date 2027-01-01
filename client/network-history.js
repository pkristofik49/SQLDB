import { shallowReactive, ref } from 'vue';
import { demoMode } from '../demo/mode.js';

export const calls = shallowReactive(new Map());
export const memoryOnly = ref(false);
const buffers = new Map();
const stores = ['calls', 'bodies'];
let database;
let channel;
let timer;
let day;

export function localDay(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join('-');
}

const secret = /password|passphrase|secret|token|authorization|cookie/i;
const mask = '••••••••';
const privateSql = /\b(?:identified\s+by|password\s*(?:=|:|'|"))/i;
const sessionPath = /(\/sessions\/)[^/?]+/g;
const sensitiveHeader = /auth|key|session|signature|credential|csrf|xsrf/i;
const sensitiveParam =
  /[?&][^=&#]*(?:token|key|secret|password|signature|session)[^=&#]*=/i;
export function safeHeaders(headers) {
  if (!headers) return;
  const entries = [];
  for (const [name, value] of new Headers(headers)) {
    const hide =
      secret.test(name) ||
      sensitiveHeader.test(name) ||
      /^(basic|bearer)\s/i.test(value) ||
      sensitiveParam.test(value) ||
      /:\/\/[^/\s]+@/.test(value);
    entries.push([
      name,
      hide ? mask : value.replace(sessionPath, '$1:session'),
    ]);
  }
  return entries;
}

export function safeBody(value) {
  if (value === undefined) return '';
  try {
    return JSON.stringify(value, (key, item) => {
      if (
        secret.test(key) ||
        /^(sessionId|privateKey|gitKey|apiKey)$/i.test(key)
      )
        return mask;
      if (typeof item === 'string') {
        if (privateSql.test(item) || item.includes('PRIVATE KEY-----'))
          return mask;
        return item.replace(/(https?:\/\/)[^/\s]+@/gi, '$1' + mask + '@');
      }
      if (item && Array.isArray(item.columns) && Array.isArray(item.rows)) {
        const hidden = item.columns.map((c) => secret.test(c?.name ?? c));
        if (hidden.some(Boolean))
          return {
            ...item,
            rows: item.rows.map((row) =>
              Array.isArray(row)
                ? row.map((v, i) => (hidden[i] ? mask : v))
                : row,
            ),
          };
      }
      return item;
    });
  } catch {
    return mask;
  }
}
function safePath(path) {
  const url = new URL('/api' + path, 'http://localhost');
  for (const key of [...url.searchParams.keys()])
    if (secret.test(key) || privateSql.test(url.searchParams.get(key)))
      url.searchParams.set(key, mask);
  return url.pathname.replace(sessionPath, '$1:session') + url.search;
}

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('sqldb-network', 1);
    req.onupgradeneeded = () => {
      for (const name of stores) req.result.createObjectStore(name);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function reset() {
  calls.clear();
  buffers.clear();
}
function rollover() {
  const now = new Date();
  const today = localDay(now);
  if (day === today) return;
  day = today;
  reset();
  clearTimeout(timer);
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  timer = setTimeout(rollover, midnight - now + 10);
  if (!database) return;
  const tx = database.transaction(stores, 'readwrite');
  for (const name of stores) {
    const store = tx.objectStore(name);
    store.delete(IDBKeyRange.upperBound(today + ':', true));
    store.delete(IDBKeyRange.lowerBound(today + ';'));
  }
  const req = tx.objectStore('calls').getAll();
  req.onsuccess = () => {
    if (today === day) for (const item of req.result) calls.set(item.id, item);
  };
}
async function initialize() {
  try {
    database = await open();
    day = null;
    rollover();
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('sqldb-network');
      channel.onmessage = ({ data }) => {
        rollover();
        if (data.day !== day) return;
        if (data.call) calls.set(data.call.id, data.call);
        else reset();
      };
    }
  } catch {
    memoryOnly.value = true;
    rollover();
  }
  document.addEventListener('visibilitychange', rollover);
  window.addEventListener('pageshow', rollover);
}
const ready =
  typeof window !== 'undefined' && !demoMode ? initialize() : Promise.resolve();

function save(call, bodies) {
  calls.set(call.id, call);
  buffers.set(call.id, bodies);
  if (!database) return;
  const tx = database.transaction(stores, 'readwrite');
  tx.oncomplete = () => {
    buffers.delete(call.id);
    channel?.postMessage({ day: call.day, call });
  };
  tx.onabort = () => {
    memoryOnly.value = true;
  };
  tx.objectStore('calls').put(call, call.id);
  tx.objectStore('bodies').put(bodies, call.id);
}
export function startCall(path, method = 'GET', body, headers) {
  // Diagnostics must never delay or prevent a request.
  try {
    const time = Date.now();
    const started = performance.now();
    const date = localDay(new Date(time));
    const id = date + ':' + crypto.randomUUID();
    const call = { id, day: date, time, method, path: safePath(path) };
    const request = safeBody(body);
    const requestHeaders = safeHeaders(headers);
    const pending = ready.then(() => {
      rollover();
      if (day !== date) return;
      calls.set(id, call);
      buffers.set(id, { request, requestHeaders, response: '' });
    });
    return (status, data, responseHeaders) => {
      const duration = Math.round(performance.now() - started);
      pending
        .then(() => {
          rollover();
          if (!calls.has(id) || day !== date) return;
          save(
            { ...call, status, duration },
            {
              request,
              requestHeaders,
              response: safeBody(data),
              responseHeaders: safeHeaders(responseHeaders),
            },
          );
        })
        .catch(() => {
          memoryOnly.value = true;
        });
    };
  } catch {
    return () => {};
  }
}
export async function readBodies(id) {
  await ready;
  if (buffers.has(id)) return buffers.get(id);
  if (!database) return;
  return new Promise((resolve) => {
    const req = database.transaction('bodies').objectStore('bodies').get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(undefined);
  });
}
export async function clearCalls() {
  await ready;
  reset();
  if (!database) return;
  const tx = database.transaction(stores, 'readwrite');
  for (const name of stores) tx.objectStore(name).clear();
  tx.oncomplete = () => channel?.postMessage({ day });
}
