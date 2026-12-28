// Minimal YAML for JETLINE records: block maps, block lists (incl. lists of maps), and
// scalars (strings, numbers, booleans, null). JSON input is also accepted on parse.

const plain = /^[A-Za-z_][A-Za-z0-9_ .:\-/]*$/;
const reserved = /^(true|false|null|yes|no|on|off|~|-?\d[\d_.eE+-]*)$/i;

function scalar(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1000) / 1000) : 'null';
  const s = String(v);
  if (s && plain.test(s) && !reserved.test(s) && !s.includes(': ') && !s.endsWith(':')) return s;
  return JSON.stringify(s);
}

export function toYAML(value, indent = 0) {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return value.map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const keys = Object.keys(item);
        if (!keys.length) return `${pad}- {}`;
        const body = toYAML(item, indent + 2).split('\n');
        body[0] = `${pad}- ${body[0].trimStart()}`;
        return body.join('\n');
      }
      if (Array.isArray(item)) return `${pad}-\n${toYAML(item, indent + 2)}`;
      return `${pad}- ${scalar(item)}`;
    }).join('\n');
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (!keys.length) return '{}';
    return keys.map((k) => {
      const v = value[k];
      const key = plain.test(k) ? k : JSON.stringify(k);
      if (v && typeof v === 'object') {
        const inner = toYAML(v, indent + 2);
        if (inner === '[]' || inner === '{}') return `${pad}${key}: ${inner}`;
        return `${pad}${key}:\n${inner}`;
      }
      return `${pad}${key}: ${scalar(v)}`;
    }).join('\n');
  }
  return pad + scalar(value);
}

function parseScalar(t) {
  t = t.trim();
  if (t === '' || t === '~' || t === 'null') return null;
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t === '[]') return [];
  if (t === '{}') return {};
  if (t[0] === '"') return JSON.parse(t);
  if (t[0] === "'") return t.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t)) return Number(t);
  return t;
}

function splitKey(line) {
  // returns [key, rest] for "key: rest" (key may be quoted), or null
  let i = 0, key;
  if (line[0] === '"') {
    let j = 1;
    while (j < line.length && !(line[j] === '"' && line[j - 1] !== '\\')) j++;
    key = JSON.parse(line.slice(0, j + 1));
    i = j + 1;
  } else {
    const m = /^([^:#]+?):(\s|$)/.exec(line);
    if (!m) return null;
    key = m[1].trim();
    i = m[1].length;
  }
  if (line[i] !== ':') return null;
  return [key, line.slice(i + 1).trim()];
}

export function parseYAML(text) {
  const src = text.replace(/^﻿/, '');
  const trimmed = src.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return JSON.parse(trimmed);
  const lines = src.split(/\r?\n/).map((raw) => ({
    ind: raw.length - raw.trimStart().length,
    txt: raw.trim()
  }))
    .filter((l) => l.txt && !l.txt.startsWith('#') && l.txt !== '---');
  let i = 0;
  function block(ind) {
    if (i >= lines.length) return null;
    if (lines[i].txt.startsWith('- ') || lines[i].txt === '-') return list(lines[i].ind);
    return map(lines[i].ind);
  }
  function map(ind, first) {
    const out = {};
    while (i < lines.length && lines[i].ind === ind && !(lines[i].txt.startsWith('- ') && !first)) {
      const kv = splitKey(lines[i].txt);
      if (!kv) throw new Error(`YAML: cannot read line ${i + 1}: ${lines[i].txt}`);
      const [k, rest] = kv;
      i++;
      if (rest === '')
        out[k] = i < lines.length && lines[i].ind > ind
          ? block(lines[i].ind)
          : (i < lines.length && lines[i].ind === ind && lines[i].txt.startsWith('- ') ? list(ind) : null);
      else out[k] = parseScalar(rest);
      first = false;
    }
    return out;
  }
  function list(ind) {
    const out = [];
    while (i < lines.length
      && lines[i].ind === ind
      && (lines[i].txt.startsWith('- ') || lines[i].txt === '-')) {
      const rest = lines[i].txt === '-' ? '' : lines[i].txt.slice(2);
      if (rest === '') {
        i++;
        out.push(i < lines.length && lines[i].ind > ind ? block(lines[i].ind) : null);
        continue;
      }
      const kv = rest[0] !== '"' || /^"[^"]*":/.test(rest) ? splitKey(rest) : null;
      if (kv) {
        // map item: first key on the dash line, following keys indented by 2
        lines[i] = { ind: ind + 2, txt: rest };
        out.push(map(ind + 2, true));
      } else {
        out.push(parseScalar(rest));
        i++;
      }
    }
    return out;
  }
  return block(lines.length ? lines[0].ind : 0);
}
