import { scanSql } from './sql-highlight.js';
import { adapters, adapterFor } from './adapters.js';

export const relations = ['TABLE', 'VIEW', 'MATERIALIZED VIEW'];
export const engines = Object.fromEntries(
  Object.entries(adapters).map(([k, a]) => [k, a.comparison.types]),
);

// Use the same allowlist for reading saved preferences and watching edits.
// Sessions, schema names, individual objects and results stay in the tab.
export function comparisonPreferences(engine, value) {
  const prefs = {
    types: ['TABLE', 'VIEW'],
    pattern: '',
    exclude: '',
    mode: 'definition',
    ignoreSchema: true,
    ignoreNoInmemory: true,
    ignoreSysIndexNames: true,
    mergePackages: false,
    ignoreSpace: true,
    ignoreCase: false,
    ignoreComments: false,
    sequence: {
      compareCurrent: false,
      recreate: true,
      compareMin: false,
    },
    oracleCode: {
      ignoreSpace: true,
      ignoreQuotes: true,
      ignoreComments: false,
      caseSensitive: false,
      formatBefore: false,
    },
    ignoreStorage: true,
    includeConstraints: true,
    includeComments: false,
  };
  if (!value) return prefs;
  if (['definition', 'structure', 'names'].includes(value.mode))
    prefs.mode = value.mode;
  if (Array.isArray(value.types)) {
    const types = engines[engine].filter((type) => value.types.includes(type));
    if (types.length || !value.types.length) prefs.types = types;
  }
  for (const key of ['pattern', 'exclude']) {
    if (typeof value[key] === 'string') prefs[key] = value[key];
  }
  function copyFlags(target, source) {
    for (const key of Object.keys(target)) {
      if (
        typeof target[key] === 'boolean' &&
        typeof source?.[key] === 'boolean'
      )
        target[key] = source[key];
    }
  }
  copyFlags(prefs, value);
  copyFlags(prefs.oracleCode, value.oracleCode);
  copyFlags(prefs.sequence, value.sequence);
  return prefs;
}

export function comparisonSchema({ profile, objects }) {
  return adapterFor(profile.type).comparison.schema(profile, objects);
}

export function comparisonSettings(session, object) {
  return {
    ...comparisonPreferences(),
    single: !!object,
    source: {
      session,
      schema: object?.schema ?? '',
      name: object?.name ?? '',
    },
    target: { session: '', schema: '', name: object?.name ?? '' },
    type: object?.type ?? 'TABLE',
    report: null,
    filter: 'changes',
    search: '',
  };
}

// Wildcards are literal except for * and ?. Keep matching bounded even for
// repeated stars in a pattern tested against thousands of object names.
function matches(pattern, value) {
  let i = 0,
    j = 0,
    star = -1,
    restart = 0;
  while (j < value.length) {
    if (pattern[i] === '*') {
      star = i++;
      restart = j;
    } else if (pattern[i] === '?' || pattern[i] === value[j]) {
      i++;
      j++;
    } else if (star >= 0) {
      i = star + 1;
      j = ++restart;
    } else return false;
  }
  while (pattern[i] === '*') i++;
  return i === pattern.length;
}
function masks(input) {
  return input
    .toUpperCase()
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const packageTypes = ['PACKAGE', 'PACKAGE BODY'];

export function combinePackages(config) {
  return (
    adapters[config.engine]?.engine.capabilities.packages &&
    config.mergePackages &&
    config.mode !== 'structure' &&
    packageTypes.some((type) =>
      config.single ? config.type === type : config.types.includes(type),
    )
  );
}

export function matchObjects(source, target, settings) {
  const { single, types, type, mode } = settings;
  const merge = combinePackages(settings);
  const include = masks(settings.pattern);
  const exclude = masks(settings.exclude);
  const index = new Map();
  for (const [side, objects] of Object.entries({ source, target })) {
    for (const item of objects) {
      if (mode === 'structure' && !relations.includes(item.type)) continue;
      const combined = merge && packageTypes.includes(item.type);
      if (single) {
        if (
          (!combined && type !== item.type) ||
          item.name !== settings[side].name
        )
          continue;
      } else {
        if (!combined && !types.includes(item.type)) continue;
        const name = item.name.toUpperCase();
        if (include.length && !include.some((mask) => matches(mask, name)))
          continue;
        if (exclude.some((mask) => matches(mask, name))) continue;
      }
      const kind = combined ? 'PACKAGE' : item.type;
      const key = single ? kind : kind + '\0' + item.name;
      if (!index.has(key)) index.set(key, { type: kind });
      const row = index.get(key);
      if (combined) {
        row.mergedPackage = true;
        row[side] ??= { name: item.name, parts: {} };
        row[side].parts[item.type] = { ...item };
      } else row[side] = item;
    }
  }
  return [...index.values()].sort(
    (a, b) =>
      a.type.localeCompare(b.type) ||
      (a.source ?? a.target).name.localeCompare((b.source ?? b.target).name),
  );
}

// Share the same options between the comparison and its side-by-side view.
export function comparisonOptions(settings, engine) {
  return adapters[engine]?.comparison.options?.(settings) ?? settings;
}

// Normalize only SQL tokens. Never fold case or spaces inside data literals.
export function comparisonKeys(
  text,
  engine,
  schema,
  options,
  type = options.type,
  onToken,
) {
  const rules = adapters[engine]?.comparison;
  const omitted =
    type === 'TABLE' &&
    options.mode === 'definition' &&
    options.ignoreNoInmemory
      ? rules?.trailingNoInmemory?.(text)
      : null;
  const lines = [[]];
  const indexEnd =
    type === 'INDEX' && options.maskIndexName
      ? rules?.indexNameEnd?.(text)
      : null;
  let skipDot = false;
  scanSql(text, engine, (token, style, end) => {
    let value = token;
    if (end === indexEnd) value = '';
    else if (
      omitted &&
      end > omitted.start &&
      end <= omitted.end &&
      style !== 'comment'
    )
      value = '';
    else if (skipDot && token === '.') {
      skipDot = false;
      value = '';
    } else if (options.ignoreComments && style === 'comment') value = '';
    else if (options.ignoreSpace && /^\s+$/.test(token)) value = '';
    else if (style !== 'comment') {
      const quoted = token.startsWith('"');
      const identifier = quoted
        ? token.slice(1, -1).replaceAll('""', '"')
        : rules?.lowerCaseIdentifiers
          ? token.toLowerCase()
          : token.toUpperCase();
      if (
        options.ignoreSchema &&
        identifier === schema &&
        (quoted || /^[\p{L}_]/u.test(token)) &&
        /^\s*\./.test(text.slice(end))
      ) {
        skipDot = true;
        value = '';
      } else if (quoted && options.ignoreQuotes && token.endsWith('"')) {
        value = options.ignoreCase ? identifier.toUpperCase() : identifier;
      } else if (options.ignoreCase && style !== 'string' && !quoted)
        value = token.toUpperCase();
    }
    onToken?.(token, value, end);
    const parts = value.split('\n');
    const count = token.split('\n').length;
    for (let i = 0; i < count; i++) {
      if (i) lines.push([]);
      if (value) lines.at(-1).push(JSON.stringify(parts[i]));
    }
  });
  return lines.map((tokens) => tokens.join('|'));
}

export function comparisonKey(text, schema, settings, type) {
  const lines = comparisonKeys(text, settings.engine, schema, settings, type);
  return settings.ignoreSpace
    ? lines.filter(Boolean).join('|')
    : lines.join('\n');
}

export function compareText(target, source, settings, type = settings.type) {
  return (
    comparisonKey(target, settings.target.schema, settings, type) ===
    comparisonKey(source, settings.source.schema, settings, type)
  );
}

export function displayText(data, settings, type = settings.type, schema = '') {
  if (data.definition != null) {
    const text = data.definition.replace(/\r\n?/g, '\n');
    const key = (clause) => comparisonKey(clause, schema, settings, type);
    const display = adapters[settings.engine]?.comparison.display;
    return display?.(text, settings, type, key) ?? text;
  }
  const comment = (value) =>
    settings.includeComments && value != null
      ? ' COMMENT ' + "'" + value.replaceAll("'", "''") + "'"
      : '';
  const lines = data.columns.map(
    (c) =>
      [
        '"' + c.name.replaceAll('"', '""') + '"',
        c.type,
        c.nullable ? 'NULL' : 'NOT NULL',
        c.primaryKey ? 'PRIMARY KEY' : '',
        c.defaultValue != null ? 'DEFAULT ' + c.defaultValue : '',
      ]
        .filter(Boolean)
        .join(' ') + comment(c.comment),
  );
  if (comment(data.comment)) lines.unshift(comment(data.comment).trim());
  return lines.join('\n');
}

// LCS for small regions. Split large packages around unique matching lines
// before allocating a matrix, bounding memory even for unrelated sources.
export function alignLines(left, right) {
  const result = [];
  function region(a, b, x, y, depth) {
    while (a < b && x < y && left[a] === right[x])
      result.push([a++, x++, false]);
    let tail = 0;
    while (a < b && x < y && left[b - 1] === right[y - 1]) {
      b--;
      y--;
      tail++;
    }
    const n = b - a,
      m = y - x;
    function change(i, j) {
      while (a < i || x < j)
        result.push([a < i ? a++ : null, x < j ? x++ : null, true]);
    }
    if (n && m && n * m <= 1000000) {
      const width = m + 1;
      const dp = new Uint32Array((n + 1) * width);
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          const k = i * width + j;
          dp[k] =
            left[a + i] === right[x + j]
              ? dp[k + width + 1] + 1
              : Math.max(dp[k + width], dp[k + 1]);
        }
      }
      for (let i = a, j = x; i < b && j < y;) {
        if (left[i] === right[j]) {
          change(i, j);
          result.push([i++, j++, false]);
          a = i;
          x = j;
        } else {
          const k = (i - b + n) * width + j - y + m;
          if (dp[k + width] >= dp[k + 1]) i++;
          else j++;
        }
      }
    } else if (n && m && depth < 16) {
      const positions = new Map();
      for (let j = x; j < y; j++)
        positions.set(right[j], positions.has(right[j]) ? -1 : j);
      for (let step = 0; step < n; step++) {
        const i =
          a +
          Math.floor((n - 1) / 2) +
          (step % 2 ? 1 : -1) * Math.ceil(step / 2);
        if (i < a || i >= b) continue;
        const j = positions.get(left[i]);
        if (j == null || j < x) continue;
        region(a, i, x, j, depth + 1);
        result.push([i, j, false]);
        region(i + 1, b, j + 1, y, depth + 1);
        a = b;
        x = y;
        break;
      }
    }
    change(b, y);
    for (let i = 0; i < tail; i++) result.push([b + i, y + i, false]);
  }
  region(0, left.length, 0, right.length, 0);
  return result;
}
