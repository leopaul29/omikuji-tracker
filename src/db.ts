import { Dexie, type EntityTable } from 'dexie';

export interface Omikuji {
  id: number;
  shrine: string;
  location?: string;
  drawnAt: string; // local date, YYYY-MM-DD
  rank?: string;
  notes?: string;
  photoId?: number;
  createdAt: number;
  updatedAt: number;
}

export interface Prediction {
  id: number;
  omikujiId: number;
  text: string;
  completedAt?: number; // epoch ms; unset = pending
  order: number;
}

export interface Photo {
  id: number;
  blob: Blob;
}

export const db = new Dexie('omikuji-tracker') as Dexie & {
  omikuji: EntityTable<Omikuji, 'id'>;
  predictions: EntityTable<Prediction, 'id'>;
  photos: EntityTable<Photo, 'id'>;
};
db.version(1).stores({
  omikuji: '++id, drawnAt',
  predictions: '++id, omikujiId',
  photos: '++id',
});

export const RANKS: [string, string][] = [
  ['大吉', 'Great blessing'],
  ['中吉', 'Middle blessing'],
  ['小吉', 'Small blessing'],
  ['吉', 'Blessing'],
  ['半吉', 'Half blessing'],
  ['末吉', 'Future blessing'],
  ['末小吉', 'Future small blessing'],
  ['凶', 'Curse'],
  ['大凶', 'Great curse'],
];

export interface OmikujiInput {
  id?: number;
  shrine: string;
  location?: string;
  drawnAt: string;
  rank?: string;
  notes?: string;
  photo?: Blob; // undefined = keep the current photo
  predictions: { id?: number; text: string }[];
}

/** Create or update one omikuji, its photo and its predictions in one transaction. */
export function saveOmikuji(input: OmikujiInput): Promise<number> {
  return db.transaction('rw', db.omikuji, db.predictions, db.photos, async () => {
    const now = Date.now();
    const old = input.id ? await db.omikuji.get(input.id) : undefined;
    if (input.id && !old) throw new Error(`Omikuji ${input.id} not found`);

    let photoId = old?.photoId;
    if (input.photo) {
      if (photoId) await db.photos.put({ id: photoId, blob: input.photo });
      else photoId = await db.photos.add({ blob: input.photo } as Photo);
    }

    const record = {
      shrine: input.shrine.trim(),
      location: input.location?.trim() || undefined,
      drawnAt: input.drawnAt,
      rank: input.rank || undefined,
      notes: input.notes?.trim() || undefined,
      photoId,
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
    };
    const id = old ? (await db.omikuji.put({ ...record, id: old.id }), old.id) : await db.omikuji.add(record as Omikuji);

    const existing = await db.predictions.where({ omikujiId: id }).toArray();
    const kept = new Set(input.predictions.map((p) => p.id).filter(Boolean));
    await db.predictions.bulkDelete(existing.filter((p) => !kept.has(p.id)).map((p) => p.id));

    const rows = input.predictions
      .map((p) => ({ ...p, text: p.text.trim() }))
      .filter((p) => p.text);
    for (const [order, p] of rows.entries()) {
      const prev = existing.find((e) => e.id === p.id);
      if (prev) await db.predictions.put({ ...prev, text: p.text, order });
      else await db.predictions.add({ omikujiId: id, text: p.text, order } as Prediction);
    }
    return id;
  });
}

export async function toggleFulfilled(id: number): Promise<void> {
  const p = await db.predictions.get(id);
  if (!p) return;
  await db.predictions.update(id, { completedAt: p.completedAt ? undefined : Date.now() });
}

export function deleteOmikuji(id: number): Promise<void> {
  return db.transaction('rw', db.omikuji, db.predictions, db.photos, async () => {
    const o = await db.omikuji.get(id);
    if (!o) return;
    await db.predictions.where({ omikujiId: id }).delete();
    if (o.photoId) await db.photos.delete(o.photoId);
    await db.omikuji.delete(id);
  });
}

/** Whole days from the local draw date to the day `at` falls on. */
export function daysSince(drawnAt: string, at: number): number {
  const [y, m, d] = drawnAt.split('-').map(Number);
  const end = new Date(at);
  return Math.round((new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime() - new Date(y, m - 1, d).getTime()) / 864e5);
}

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
