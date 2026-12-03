import test from 'node:test';
import assert from 'node:assert/strict';
import { OFFLINE_LIMITS } from '../src/lib/offlineConfig.mjs';
import { countUsedSlots, hasCapacity, nextChapters, rangeChapters } from '../src/lib/offlineRules.mjs';

test('quota check reserves headroom and handles unsupported estimates', () => {
  assert.equal(hasCapacity({ quota: 1000, usage: 800 }, 100), true);
  assert.equal(hasCapacity({ quota: 1000, usage: 950 }, 100), false);
  assert.equal(hasCapacity(null, 100), true);
});

test('batch selection skips saved and queued chapters in numeric order', () => {
  const chapters = [{ number: 3 }, { number: 2 }, { number: 1 }, { number: 4 }];
  const records = [{ chapter: '1', status: 'downloaded' }, { chapter: '2', status: 'queued' }];
  assert.deepEqual(nextChapters(chapters, records, 2).map((item) => item.number), [3, 4]);
  assert.deepEqual(rangeChapters(chapters, records, '2', '3').map((item) => item.number), [3]);
  assert.deepEqual(rangeChapters(chapters, records, '', '3'), []);
});

test('slot count includes in-progress and partially saved errors', () => {
  assert.equal(OFFLINE_LIMITS.maxChapters, 300);
  assert.equal(OFFLINE_LIMITS.concurrentChapters, 2);
  assert.equal(countUsedSlots([
    { status: 'downloaded' }, { status: 'queued' }, { status: 'downloading' },
    { status: 'error', completed: 2 }, { status: 'error', completed: 0 },
  ]), 4);
});

test('large series offers the next 50, next 100, or a selected range', () => {
  const chapters = Array.from({ length: 133 }, (_, index) => ({ number: 133 - index }));
  const records = Array.from({ length: 12 }, (_, index) => ({ chapter: String(index + 1), status: 'downloaded' }));
  assert.deepEqual(nextChapters(chapters, records, OFFLINE_LIMITS.batchSizes[0]).map((item) => item.number), Array.from({ length: 50 }, (_, index) => index + 13));
  assert.deepEqual(nextChapters(chapters, records, OFFLINE_LIMITS.batchSizes[1]).map((item) => item.number), Array.from({ length: 100 }, (_, index) => index + 13));
  assert.deepEqual(rangeChapters(chapters, records, 60, 65).map((item) => item.number), [60, 61, 62, 63, 64, 65]);
});
