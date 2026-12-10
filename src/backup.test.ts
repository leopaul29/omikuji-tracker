import 'fake-indexeddb/auto';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { beforeEach, expect, test } from 'vitest';
import { exportBackup, readBackup, restoreBackup } from './backup';
import { db, saveOmikuji, toggleFulfilled } from './db';

const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

beforeEach(async () => {
  await Promise.all([db.omikuji.clear(), db.predictions.clear(), db.photos.clear()]);
  const id = await saveOmikuji({ shrine: '神田明神', drawnAt: '2026-01-01', rank: '大吉', photo: new Blob(['jpeg-bytes'], { type: 'image/jpeg' }),
    predictions: [{ text: '待人 きます' }, { text: '失物 でる' }] });
  await saveOmikuji({ shrine: 'No photo shrine', drawnAt: '2026-02-01', predictions: [] });
  await toggleFulfilled((await db.predictions.where({ omikujiId: id }).first())!.id);
});

test('export then restore gives back the same data and photo bytes', async () => {
  const before = { o: await db.omikuji.toArray(), p: await db.predictions.toArray() };
  const zip = await bytes(await exportBackup());
  await Promise.all([db.omikuji.clear(), db.predictions.clear(), db.photos.clear()]);

  await restoreBackup(readBackup(zip));
  expect(await db.omikuji.toArray()).toEqual(before.o);
  expect(await db.predictions.toArray()).toEqual(before.p);
  const photo = (await db.photos.toArray())[0];
  expect(new TextDecoder().decode(await bytes(photo.blob))).toBe('jpeg-bytes');
});

test('a bad file is rejected before anything is deleted', async () => {
  expect(() => readBackup(new Uint8Array([1, 2, 3]))).toThrow('not a backup zip');
  const files = unzipSync(await bytes(await exportBackup()));
  delete files[Object.keys(files).find((f) => f.startsWith('photos/'))!];
  expect(() => readBackup(zipSync(files))).toThrow('missing');
  expect(() => readBackup(zipSync({ 'data.json': strToU8('{"app":"other"}') }))).toThrow('not an Omikuji Tracker backup');
  expect(await db.omikuji.count()).toBe(2);
});
