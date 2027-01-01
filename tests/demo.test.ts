/// <reference types="node" />
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deriveKey, demoImports } from '../scripts/demo.ts';
import { CATEGORIES, txnId } from '../src/contract.ts';
import { ImportRequest } from '../src/schema.ts';

test('a key is derived as docs/accounts.md says', () => {
  assert.equal(deriveKey('test.user@example.com', 'correct horse battery'), '9jMHiACHwBBZ3ji0H9BYoeiNDs36IKC8q-Lvt-GcyNA');
  assert.equal(deriveKey(' A@b.co ', 'pässwörd ₹ 1234'), 'Ci2pDvchPXUc5X6ce8R35KrdatYKzmVsibBf13jC2eI');
});

test('the invented history is valid, always the same, and covers eight months and every category', () => {
  for (const today of ['2026-12-28', '2027-01-01', '2028-02-29']) {
    const imports = demoImports(today);
    assert.deepEqual(imports, demoImports(today));
    for (const r of imports) {
      assert.ok(ImportRequest.safeParse(r).success);
      assert.ok(r.txns.every((t) => t.date >= r.periodStart && t.date <= r.periodEnd && t.date <= today));
    }
    const txns = new Map(imports.flatMap((r) => r.txns.map((t) => [txnId(r.account.id, t), t])));
    assert.equal(new Set([...txns.values()].map((t) => t.date.slice(0, 7))).size, 8);
    assert.deepEqual(CATEGORIES.filter((c) => ![...txns.values()].some((t) => t.category === c)), []);
    assert.equal(new Set(imports.map((r) => r.account.bank)).size, 3);
  }
});

test('the demo script refuses production', () => {
  const run = (...args: string[]) => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/demo.ts', import.meta.url)), ...args], { encoding: 'utf8' });
  for (const args of [['production'], ['production', '--delete'], [], ['development', 'production']]) {
    const { status, stderr } = run(...args);
    assert.equal(status, 1);
    assert.match(stderr, /Never production/);
  }
});
