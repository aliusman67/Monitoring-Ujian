import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  APP_BACKGROUND,
  applyAppExitTolerance,
  dedupFirstPerType,
  dropRecentTypes,
  effectiveOccurredAt,
} from '@/lib/violation-dedup';

const T0 = Date.parse('2026-11-14T08:00:00.000Z');
const at = (offsetMs: number) => new Date(T0 + offsetMs);

describe('applyAppExitTolerance', () => {
  it('APP_BACKGROUND < toleransi diabaikan, >= toleransi dihitung (500 ms)', () => {
    const items = [
      { typeCode: APP_BACKGROUND, durationMs: 499 },
      { typeCode: APP_BACKGROUND, durationMs: 500 },
    ];
    const { counted, ignored } = applyAppExitTolerance(items, 500);
    assert.deepEqual(counted, [items[1]]);
    assert.equal(ignored, 1);
  });

  it('APP_BACKGROUND tanpa durationMs dan tipe lain selalu dihitung', () => {
    const items = [{ typeCode: APP_BACKGROUND }, { typeCode: 'COPY_ATTEMPT', durationMs: 1 }];
    assert.equal(applyAppExitTolerance(items, 500).counted.length, 2);
  });
});

describe('dedupFirstPerType', () => {
  it('hanya kejadian pertama per tipe yang dipertahankan', () => {
    const items = [
      { typeCode: 'COPY_ATTEMPT', clientEventId: 'a' },
      { typeCode: 'COPY_ATTEMPT', clientEventId: 'b' },
      { typeCode: 'SCREENSHOT_TAKEN', clientEventId: 'c' },
    ];
    const { unique, types, dupes } = dedupFirstPerType(items);
    assert.deepEqual(
      unique.map((item) => item.clientEventId),
      ['a', 'c'],
    );
    assert.deepEqual([...types].sort(), ['COPY_ATTEMPT', 'SCREENSHOT_TAKEN']);
    assert.equal(dupes, 1);
  });
});

describe('dropRecentTypes', () => {
  it('membuang tipe yang sudah tercatat dalam jendela', () => {
    const items = [{ typeCode: 'COPY_ATTEMPT' }, { typeCode: 'SCREENSHOT_TAKEN' }];
    const { toRecord, dupes } = dropRecentTypes(items, new Set(['COPY_ATTEMPT']));
    assert.deepEqual(toRecord, [items[1]]);
    assert.equal(dupes, 1);
  });

  it('tanpa tipe baru-baru ini semua dicatat', () => {
    const items = [{ typeCode: 'COPY_ATTEMPT' }];
    assert.deepEqual(dropRecentTypes(items, new Set()), { toRecord: items, dupes: 0 });
  });
});

describe('effectiveOccurredAt', () => {
  const earliest = at(0);
  const now = at(60_000);
  it('memakai occurredAt klien bila di dalam rentang sesi', () => {
    assert.deepEqual(effectiveOccurredAt(at(30_000), earliest, now), at(30_000));
  });
  it('jatuh ke jam server bila kosong, sebelum sesi, atau di masa depan', () => {
    assert.deepEqual(effectiveOccurredAt(undefined, earliest, now), now);
    assert.deepEqual(effectiveOccurredAt(at(0), earliest, now), now);
    assert.deepEqual(effectiveOccurredAt(at(61_000), earliest, now), now);
  });
});
