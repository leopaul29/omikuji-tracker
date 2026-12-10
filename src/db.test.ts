import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { db, daysSince, deleteOmikuji, saveOmikuji, toggleFulfilled } from './db';

test('create, tick, edit and delete keep predictions and photo consistent', async () => {
  const id = await saveOmikuji({
    shrine: ' 神田明神 ', drawnAt: '2026-01-01', rank: '大吉', photo: new Blob(['a']),
    predictions: [{ text: '待人 きます' }, { text: '  ' }, { text: '失物 でるでしょう' }],
  });
  let preds = await db.predictions.where({ omikujiId: id }).sortBy('order');
  expect(preds.map((p) => p.text)).toEqual(['待人 きます', '失物 でるでしょう']);
  expect((await db.omikuji.get(id))!.shrine).toBe('神田明神');

  await toggleFulfilled(preds[0].id);
  const done = (await db.predictions.get(preds[0].id))!.completedAt;
  expect(done).toBeTypeOf('number');

  // Edit: reword the ticked one, drop the other, add a new one. The tick must survive.
  await saveOmikuji({ id, shrine: '神田明神', drawnAt: '2026-01-01',
    predictions: [{ id: preds[0].id, text: '待人 来る' }, { text: '旅行 よし' }] });
  preds = await db.predictions.where({ omikujiId: id }).sortBy('order');
  expect(preds.map((p) => [p.text, p.completedAt])).toEqual([['待人 来る', done], ['旅行 よし', undefined]]);
  expect(await db.photos.count()).toBe(1);

  await toggleFulfilled(preds[0].id);
  expect((await db.predictions.get(preds[0].id))!.completedAt).toBeUndefined();

  await deleteOmikuji(id);
  expect([await db.omikuji.count(), await db.predictions.count(), await db.photos.count()]).toEqual([0, 0, 0]);
});

test('daysSince counts calendar days from the draw date', () => {
  expect(daysSince('2026-01-01', new Date(2026, 0, 1, 23, 59).getTime())).toBe(0);
  expect(daysSince('2026-01-01', new Date(2026, 1, 1, 0, 1).getTime())).toBe(31);
});
