import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { exportBackup, readBackup, restoreBackup } from './backup';
import { db, today } from './db';

const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function BackupScreen() {
  const counts = useLiveQuery(async () => ({ omikuji: await db.omikuji.count(), photos: await db.photos.count() }));
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(task: () => Promise<string | void>) {
    setBusy(true); setError(''); setStatus('');
    try { const msg = await task(); if (msg) setStatus(msg); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const download = () => run(async () => {
    const url = URL.createObjectURL(await exportBackup());
    const a = Object.assign(document.createElement('a'), { href: url, download: `omikuji-backup-${today()}.zip` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // iOS opens the file asynchronously
    return 'Backup created. Keep the file somewhere safe (Files, iCloud Drive, Google Drive…).';
  });

  const restore = (file?: File) => file && run(async () => {
    const backup = readBackup(new Uint8Array(await file.arrayBuffer()));
    const total = backup.manifest.omikuji.length;
    const date = new Date(backup.manifest.exportedAt).toLocaleString('en-GB');
    if (!confirm(`Replace everything on this device (${counts?.omikuji ?? 0} omikuji) with this backup from ${date} (${total} omikuji)? This cannot be undone.`)) return;
    await restoreBackup(backup);
    return `Restored ${total} omikuji and ${n(backup.photos.size, 'photo')}.`;
  });

  return (
    <div className="form">
      <div className="row"><a className="btn ghost" href="#/">← Journal</a></div>
      <h1>Backup</h1>
      <p className="muted">
        Your diary lives only in this browser. Export a backup regularly: clearing site data or losing the phone erases it.
      </p>
      {counts && <p>{counts.omikuji} omikuji · {n(counts.photos, 'photo')} on this device</p>}
      <button className="btn primary" disabled={busy || !counts?.omikuji} onClick={download}>Export backup (.zip)</button>

      <h2>Restore</h2>
      <p className="muted">Replaces everything on this device with the contents of a backup file.</p>
      <label className="btn">
        {busy ? 'Working…' : 'Import backup…'}
        <input type="file" accept=".zip,application/zip" hidden disabled={busy}
          onChange={(e) => { restore(e.target.files?.[0]); e.target.value = ''; }} />
      </label>

      {status && <p role="status">{status}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
