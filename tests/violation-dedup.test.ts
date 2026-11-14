import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  APP_BACKGROUND,
  applyAppExitTolerance,
  dedupFirstPerType,
  dropRecentTypes,
  effectiveOccurredAt,
  planAppExits,
  type AppExitRow,
} from '@/lib/violation-dedup';

const T0 = Date.parse('2026-11-14T08:00:00.000Z');
const at = (offsetMs: number) => new Date(T0 + offsetMs);

const WINDOW = 10_000;
type Exit = { typeCode: string; clientEventId: string; occurredAt: Date; durationMs?: number };
const exit = (id: string, offsetMs: number, durationMs?: number): Exit => ({
  typeCode: APP_BACKGROUND,
  clientEventId: id,
  occurredAt: at(offsetMs),
  durationMs,
});
const row = (id: bigint, offsetMs: number, durationMs: number | null): AppExitRow => ({
  id,
  occurredAt: at(offsetMs),
  durationMs,
});
const plan = (items: Exit[], existing: AppExitRow[] = []) =>
  planAppExits(items, existing, WINDOW, (item) => item.occurredAt);
const ids = (items: Exit[]) => items.map((item) => item.clientEventId);

describe('planAppExits — jendela berbasis occurredAt (C1)', () => {
  it('batch offline: keluar berjauhan (1 jam) tercatat semua, bukan hanya yang pertama', () => {
    const result = plan([exit('a', 0, 120_000), exit('b', 3_600_000, 90_000), exit('c', 7_200_000, 60_000)]);
    assert.deepEqual(ids(result.create), ['a', 'b', 'c']);
    assert.equal(result.inWindow, 0);
  });

  it('kejadian tepat 10 dtk setelah jangkar menjadi pelanggaran baru', () => {
    const result = plan([exit('a', 0, 600), exit('b', WINDOW, 600)]);
    assert.deepEqual(ids(result.create), ['a', 'b']);
  });

  it('kejadian dalam jendela jangkar tidak menambah pelanggaran', () => {
    const result = plan([exit('a', 0, 600), exit('b', 2_000, 60_000)]);
    assert.deepEqual(ids(result.create), ['a']);
    assert.equal(result.inWindow, 1);
  });

  it('jangkar lintas-request diambil dari baris DB berdasarkan occurredAt', () => {
    const result = plan([exit('b', 3_000, 60_000), exit('c', 15_000, 700)], [row(1n, 0, 600)]);
    assert.deepEqual(ids(result.create), ['c']);
    assert.equal(result.inWindow, 1);
  });

  it('kejadian yang lebih tua dari jangkar tidak dianggap duplikat', () => {
    const result = plan([exit('old', -5_000, 3_000)], [row(1n, 0, 600)]);
    assert.deepEqual(ids(result.create), ['old']);
  });

  it('kirim ulang item yang sudah tercatat tidak menambah pelanggaran', () => {
    const result = plan([exit('a', 0, 600)], [row(1n, 0, 600)]);
    assert.deepEqual(result.create, []);
  });

  it('urutan batch tidak memengaruhi hasil; urutan asli dipertahankan', () => {
    const result = plan([exit('late', 20_000, 600), exit('early', 0, 600), exit('mid', 5_000, 600)]);
    assert.deepEqual(ids(result.create), ['late', 'early']);
    assert.equal(result.inWindow, 1);
  });

  it('jendela 0 (dedup dimatikan) mencatat semua', () => {
    const result = planAppExits([exit('a', 0, 600), exit('b', 1, 600)], [], 0, (item) => item.occurredAt);
    assert.equal(result.create.length, 2);
    assert.deepEqual(result.update, []);
  });
});

describe('planAppExits — durasi digabung (C1)', () => {
  it('skenario C1 dalam satu batch: 0,6 dtk lalu 60 dtk → satu pelanggaran, durasi rentang penuh', () => {
    const result = plan([exit('a', 0, 600), exit('b', 2_000, 60_000)]);
    assert.equal(result.create.length, 1);
    assert.equal(result.create[0]!.clientEventId, 'a');
    assert.equal(result.create[0]!.durationMs, 62_000);
    assert.deepEqual(result.update, []);
  });

  it('skenario C1 lintas-request: baris jangkar diperpanjang, tanpa pelanggaran baru', () => {
    const result = plan([exit('b', 3_000, 60_000)], [row(1n, 0, 600)]);
    assert.deepEqual(result.create, []);
    assert.deepEqual(result.update, [{ id: 1n, durationMs: 63_000 }]);
    assert.equal(result.inWindow, 1);
  });

  it('retry setelah penggabungan tidak menambah durasi maupun pelanggaran', () => {
    // Keadaan DB setelah request pertama: jangkar sudah 63 dtk.
    const retry = plan([exit('a', 0, 600), exit('b', 3_000, 60_000)], [row(1n, 0, 63_000)]);
    assert.deepEqual(retry.create, []);
    assert.deepEqual(retry.update, []);
  });

  it('item yang dikirim dua kali dalam batch yang sama tidak menggandakan durasi', () => {
    const result = plan([exit('a', 0, 600), exit('b', 2_000, 60_000), exit('b', 2_000, 60_000)]);
    assert.equal(result.create.length, 1);
    assert.equal(result.create[0]!.durationMs, 62_000);
  });

  it('kejadian yang tercakup rentang jangkar tidak mengubah apa pun', () => {
    const result = plan([exit('c', 5_000, 1_000)], [row(1n, 0, 63_000)]);
    assert.deepEqual(result.create, []);
    assert.deepEqual(result.update, []);
  });

  it('jangkar tidak bergeser: kejadian >= 10 dtk dari jangkar tetap pelanggaran baru', () => {
    const result = plan([exit('a', 0, 600), exit('b', 9_000, 30_000), exit('c', WINDOW, 600)]);
    assert.deepEqual(ids(result.create), ['a', 'c']);
    assert.equal(result.create[0]!.durationMs, 39_000);
    assert.equal(result.create[1]!.durationMs, 600);
  });

  it('baris lama tanpa durationMs diperlakukan berdurasi 0 lalu diperpanjang', () => {
    const result = plan([exit('b', 1_000, 5_000)], [row(7n, 0, null)]);
    assert.deepEqual(result.update, [{ id: 7n, durationMs: 6_000 }]);
  });

  it('memilih jangkar terdekat sebelum kejadian bila ada lebih dari satu', () => {
    const result = plan([exit('x', 6_000, 20_000)], [row(1n, 0, 600), row(2n, 5_000, 600)]);
    assert.deepEqual(result.update, [{ id: 2n, durationMs: 21_000 }]);
  });
});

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
