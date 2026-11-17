#!/usr/bin/env node
/**
 * Focused navigation lint for the client security area.
 *
 * Scope: src/js/api/**, src/js/entry-*.js and src/js/storage.js. Those files
 * own the URL gate (src/js/api/url-safety.js) and every navigation, redirect
 * and popup sink that consumes it. A raw `window.open(url)` or
 * `location.href = url` in this area bypasses the gate, so this check fails on
 * any non-literal target unless the line is explicitly annotated or delegates
 * to one of the validated helpers.
 *
 * Accepted targets:
 *   - string literals: window.open('/help'), location.href = '/index.html'
 *   - validated helpers: navigateTo(target), openSafeUrl(target)
 *   - lines annotated with `lint-allow: secure-navigation`
 *
 * The central module itself is exempt: it is the single sanctioned place that
 * assigns location.href and calls window.open after validation.
 */
/* global process */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const API_DIR = 'src/js/api';
const ENTRY_DIR = 'src/js';
const CENTRAL_MODULE = 'src/js/api/url-safety.js';
const CODE = /\.(?:js|mjs|cjs)$/;

const OPEN = /\bwindow\s*\.\s*open\s*\(/g;
const NAVIGATE = /\b(?:window\s*\.\s*|document\s*\.\s*)?location\s*\.\s*(?:assign|replace)\s*\(/g;
// Deliberately stop at `=` here: on masked lines the string literal after it
// is whitespace, and a trailing \s* would swallow the value we need to read
// from the original line.
const HREF = /\b(?:window\s*\.\s*|document\s*\.\s*)?location\s*\.\s*href\s*=/g;
const LOCATION = /(?<![\w.])(?:window\s*\.\s*|document\s*\.\s*)?location\s*=/g;

const SAFE_CALL = /^(?:navigateTo|openSafeUrl|resolveSafeNavigationTarget)\s*\(/;
const ANNOTATION = /lint-allow:\s*secure-navigation/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      walk(join(dir, entry.name), out);
    } else if (CODE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** Blank out comment and string/template bodies while preserving offsets. */
function mask(source) {
  const out = source.split('');
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    const next = source[i + 1];
    if (char === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') out[i++] = ' ';
    } else if (char === '/' && next === '*') {
      out[i++] = ' ';
      out[i++] = ' ';
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] !== '\n') out[i] = ' ';
        i += 1;
      }
      if (i < source.length) { out[i++] = ' '; out[i++] = ' '; }
    } else if (char === '"' || char === "'" || char === '`') {
      const quote = char;
      out[i++] = ' ';
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\') out[i++] = ' ';
        if (source[i] !== '\n') out[i] = ' ';
        i += 1;
      }
      if (i < source.length) out[i++] = ' ';
    } else {
      i += 1;
    }
  }
  return out.join('');
}

/** Balanced first argument of a call whose `(` is at `open`. */
function firstArgument(line, open) {
  const start = line.indexOf('(', open) + 1;
  let depth = 0;
  let quote = null;
  for (let i = start; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if ('([{'.includes(ch)) depth += 1;
    if (ch === ',' && depth === 0) return line.slice(start, i).trim();
    if (ch === ')' && depth === 0) return line.slice(start, i).trim();
    if (')]}'.includes(ch)) depth -= 1;
  }
  return null;
}

function isLiteral(expr) {
  const value = String(expr ?? '').trim();
  return /^'[^'\\]*(?:\\.[^'\\]*)*'$/.test(value)
    || /^"[^"\\]*(?:\\.[^"\\]*)*"$/.test(value)
    || /^`[^`${}]*`$/.test(value);
}

function files() {
  let out = [];
  try {
    out = walk(API_DIR);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const entry of readdirSync(ENTRY_DIR, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.startsWith('entry-') && CODE.test(entry.name)) {
      out.push(join(ENTRY_DIR, entry.name));
    }
  }
  const storage = join(ENTRY_DIR, 'storage.js');
  out.push(storage);
  return [...new Set(out)].filter((file) => file !== CENTRAL_MODULE && existsSync(file));
}

const failures = [];

for (const file of files()) {
  const rawLines = readFileSync(file, 'utf8').split('\n');
  const masked = mask(rawLines.join('\n')).split('\n');
  rawLines.forEach((rawLine, index) => {
    if (ANNOTATION.test(rawLine)) return;
    const line = masked[index] || '';
    const check = (pattern, isCall) => {
      pattern.lastIndex = 0;
      for (const match of line.matchAll(pattern)) {
        const expr = isCall
          ? firstArgument(rawLine, match.index + match[0].length - 1)
          : rawLine.slice(match.index + match[0].length).split(';')[0].trim();
        if (isLiteral(expr) || SAFE_CALL.test(String(expr ?? '').trim())) continue;
        failures.push(`${file}:${index + 1} ${match[0].trim()} ${expr ?? '<unparsed>'}`);
      }
    };
    check(OPEN, true);
    check(NAVIGATE, true);
    check(HREF, false);
    check(LOCATION, false);
  });
}

if (failures.length > 0) {
  console.error(`Found ${failures.length} raw navigation target(s) in the client security area:`);
  for (const failure of failures) console.error(`  ${failure}`);
  console.error('Use the validated helpers in src/js/api/url-safety.js, a literal target, or annotate with `lint-allow: secure-navigation`.');
  process.exit(1);
}

console.log('All navigation/open targets in the client security area are literal or validated.');
