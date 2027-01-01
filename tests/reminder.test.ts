import assert from 'node:assert/strict';
import { test } from 'node:test';
import { monthEnds } from '../src/month-ends.ts';

/** Local time, month as people count it. */
const at = (y: number, m: number, d: number, h = 9, min = 0) => new Date(y, m - 1, d, h, min);

test('every month ends on its own last day, across a year and a leap February', () => {
  assert.deepEqual(monthEnds(at(2027, 11, 5), 6), ['2027-11-30', '2027-12-31', '2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']);
  assert.deepEqual(monthEnds(at(2027, 1, 31, 20), 1), ['2027-02-28']);
});

test('on the last day it still comes before 7 pm, and not from 7 pm on', () => {
  assert.equal(monthEnds(at(2027, 1, 31, 18, 59), 12)[0], '2027-01-31');
  assert.equal(monthEnds(at(2027, 1, 31, 19), 12)[0], '2027-02-28');
  assert.equal(monthEnds(at(2027, 12, 31, 23, 59), 12)[0], '2028-01-31');
  assert.equal(monthEnds(at(2028, 2, 28, 23), 12)[0], '2028-02-29');
});

test('there are always as many as asked for, each once', () => {
  for (const now of [at(2027, 1, 1, 0), at(2027, 1, 31, 23), at(2028, 2, 29, 19)]) {
    assert.equal(new Set(monthEnds(now, 12)).size, 12);
  }
});

test('opened again after months away, it goes on from today and names the months still scheduled the same way', () => {
  const before = monthEnds(at(2027, 1, 10), 12);
  const after = monthEnds(at(2027, 9, 30, 21), 12);
  assert.equal(after[0], '2027-10-31');
  assert.deepEqual(after.filter((d) => before.includes(d)), ['2027-10-31', '2027-11-30', '2027-12-31']);
  assert.equal(monthEnds(at(2030, 6, 1), 12)[0], '2030-06-30'); // long after the last one fired
});
