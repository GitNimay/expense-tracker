/// <reference types="node" />
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DRAWINGS } from '../src/ui/android/icons.ts';

test('Android has a drawing for every symbol the app names', () => {
  const code = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(`src/${f}`, 'utf8')).join('\n');
  const used = [...code.matchAll(/(?:\bicon\(|\bios: )'([^']+)'/g)].map((m) => m[1]);
  assert.ok(used.length > 50);
  assert.deepEqual(used.filter((name) => !DRAWINGS[name]), []);
});
