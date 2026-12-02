import test from 'node:test';
import assert from 'node:assert/strict';
import { remainingMinutes } from '../reader-pace.mjs';

test('estimates remaining time after measurable reading progress', () => {
  assert.equal(remainingMinutes(0.5, 0.4, 120_000), 10);
  assert.equal(remainingMinutes(0.5, 0.4, 29_000), null);
  assert.equal(remainingMinutes(0.5, 0.5, 120_000), null);
  assert.equal(remainingMinutes(1, 0.4, 30_000), 0);
});
