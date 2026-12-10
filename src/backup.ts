import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { db, type Omikuji, type Prediction } from './db';

const APP = 'omikuji-tracker';
const FORMAT = 1;

interface Manifest {
  app: typeof APP;
  format: number;
  exportedAt: string;
  omikuji: Omikuji[];
  predictions: Prediction[];
  photos: { id: number; file: string; type: string }[];
}

export interface Backup {
  manifest: Manifest;
  photos: Map<number, Blob>;
}

/** Zip with data.json plus one file per photo under photos/. */
export async function exportBackup(): Promise<Blob> {
  const [omikuji, predictions, photos] = await db.transaction('r', db.omikuji, db.predictions, db.photos, () =>
    Promise.all([db.omikuji.toArray(), db.predictions.toArray(), db.photos.toArray()]));
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  const list: Manifest['photos'] = [];
  for (const p of photos) {
    const file = `photos/${p.id}.jpg`;
    files[file] = [new Uint8Array(await p.blob.arrayBuffer()), { level: 0 }]; // JPEG is already compressed
    list.push({ id: p.id, file, type: p.blob.type || 'image/jpeg' });
  }
  const manifest: Manifest = { app: APP, format: FORMAT, exportedAt: new Date().toISOString(), omikuji, predictions, photos: list };
  files['data.json'] = strToU8(JSON.stringify(manifest, null, 2));
  return new Blob([zipSync(files)], { type: 'application/zip' });
}

/** Parse and fully validate a backup before anything is written. Throws a readable Error. */
export function readBackup(bytes: Uint8Array): Backup {
  let files;
  try { files = unzipSync(bytes); } catch { throw new Error('This file is not a backup zip.'); }
  if (!files['data.json']) throw new Error('This zip is not an Omikuji Tracker backup (no data.json).');

  let m: Manifest;
  try { m = JSON.parse(strFromU8(files['data.json'])); } catch { throw new Error('data.json is damaged.'); }
  if (m?.app !== APP) throw new Error('This zip is not an Omikuji Tracker backup.');
  if (m.format > FORMAT) throw new Error('This backup comes from a newer version of the app. Update the app first.');
  if (![m.omikuji, m.predictions, m.photos].every(Array.isArray)) throw new Error('data.json is incomplete.');

  const photos = new Map<number, Blob>();
  for (const p of m.photos) {
    const data = files[p.file];
    if (!Number.isInteger(p.id) || !data) throw new Error(`Photo ${p.file} is missing from the zip.`);
    photos.set(p.id, new Blob([data as Uint8Array<ArrayBuffer>], { type: p.type }));
  }
  const ids = new Set<number>();
  for (const o of m.omikuji) {
    if (!Number.isInteger(o.id) || typeof o.shrine !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.drawnAt))
      throw new Error('An omikuji in the backup is malformed.');
    if (o.photoId !== undefined && !photos.has(o.photoId)) throw new Error(`The photo of "${o.shrine}" is missing.`);
    ids.add(o.id);
  }
  for (const p of m.predictions)
    if (!Number.isInteger(p.id) || !ids.has(p.omikujiId) || typeof p.text !== 'string')
      throw new Error('A prediction in the backup is malformed.');
  return { manifest: m, photos };
}

/** Replace everything on this device with the backup, all or nothing. */
export function restoreBackup({ manifest, photos }: Backup): Promise<void> {
  return db.transaction('rw', db.omikuji, db.predictions, db.photos, async () => {
    await Promise.all([db.omikuji.clear(), db.predictions.clear(), db.photos.clear()]);
    await db.photos.bulkAdd([...photos].map(([id, blob]) => ({ id, blob })));
    await db.omikuji.bulkAdd(manifest.omikuji);
    await db.predictions.bulkAdd(manifest.predictions);
  });
}
