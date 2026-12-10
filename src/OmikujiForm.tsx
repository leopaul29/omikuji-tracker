import { useEffect, useState, type FormEvent } from 'react';
import { RANKS, db, saveOmikuji, today } from './db';
import { compressPhoto } from './photo';
import { replace } from './router';
import { usePhotoUrl } from './usePhoto';

interface Row { key: number; id?: number; text: string }
let nextKey = 0;
const row = (text = '', id?: number): Row => ({ key: nextKey++, id, text });

export function OmikujiForm({ id }: { id?: number }) {
  const [loaded, setLoaded] = useState(!id);
  const [shrine, setShrine] = useState('');
  const [location, setLocation] = useState('');
  const [drawnAt, setDrawnAt] = useState(today());
  const [rank, setRank] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<Row[]>([row()]);
  const [photoId, setPhotoId] = useState<number>();
  const [photo, setPhoto] = useState<Blob>();
  const [preview, setPreview] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const storedUrl = usePhotoUrl(photo ? undefined : photoId);

  // Edit mode: load the record once.
  useEffect(() => {
    if (!id) return;
    (async () => {
      const o = await db.omikuji.get(id);
      if (!o) return setError('This omikuji no longer exists.');
      const preds = await db.predictions.where({ omikujiId: id }).sortBy('order');
      setShrine(o.shrine); setLocation(o.location ?? ''); setDrawnAt(o.drawnAt);
      setRank(o.rank ?? ''); setNotes(o.notes ?? ''); setPhotoId(o.photoId);
      setRows(preds.length ? preds.map((p) => row(p.text, p.id)) : [row()]);
      setLoaded(true);
    })();
  }, [id]);

  useEffect(() => {
    if (!photo) return setPreview(undefined);
    const u = URL.createObjectURL(photo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);

  async function pick(file?: File) {
    if (!file) return;
    setBusy(true); setError('');
    try { setPhoto(await compressPhoto(file)); }
    catch { setError('Could not read this photo. Try another one.'); }
    finally { setBusy(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!shrine.trim()) return setError('Shrine or temple name is required.');
    setBusy(true); setError('');
    try {
      const saved = await saveOmikuji({ id, shrine, location, drawnAt, rank, notes, photo, predictions: rows });
      navigator.storage?.persist?.(); // ask the browser not to evict the diary
      if (id) history.back(); // back to the detail entry instead of stacking a duplicate
      else replace(`/o/${saved}`);
    } catch (err) {
      setError(`Save failed: ${(err as Error).message}`);
      setBusy(false);
    }
  }

  if (!loaded) return <p className="empty">{error || 'Loading…'}</p>;
  const shown = preview ?? storedUrl;

  return (
    <form className="form" onSubmit={submit}>
      <h1>{id ? 'Edit omikuji' : 'New omikuji'}</h1>

      <div className="photo-field">
        {shown ? <img src={shown} alt="Omikuji slip" /> : <div className="photo-empty">No photo yet</div>}
        <div className="row">
          <label className="btn">
            Take photo
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          <label className="btn">
            Choose from library
            <input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
          </label>
        </div>
      </div>

      <label>Shrine / temple *
        <input value={shrine} onChange={(e) => setShrine(e.target.value)} required placeholder="e.g. Kanda Myojin" />
      </label>
      <label>Location
        <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="City, prefecture" />
      </label>
      <label>Date drawn
        <input type="date" value={drawnAt} max={today()} onChange={(e) => setDrawnAt(e.target.value || today())} />
      </label>

      <fieldset>
        <legend>Fortune</legend>
        <div className="chips">
          {RANKS.map(([ja, en]) => (
            <button type="button" key={ja} className={`chip ${rank === ja ? 'on' : ''}`} aria-pressed={rank === ja}
              title={en} onClick={() => setRank(rank === ja ? '' : ja)}>{ja}</button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Predictions</legend>
        {rows.map((r, i) => (
          <div className="pred-input" key={r.key}>
            <input value={r.text} aria-label={`Prediction ${i + 1}`} placeholder="e.g. 待人 きます — the person you wait for will come"
              onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, text: e.target.value } : x)))} />
            <button type="button" className="icon" aria-label={`Remove prediction ${i + 1}`}
              onClick={() => setRows(rows.length > 1 ? rows.filter((x) => x.key !== r.key) : [row()])}>✕</button>
          </div>
        ))}
        <button type="button" className="btn ghost" onClick={() => setRows([...rows, row()])}>+ Add prediction</button>
      </fieldset>

      <label>Notes / translation
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} />
      </label>

      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="btn ghost" onClick={() => history.back()}>Cancel</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Working…' : 'Save'}</button>
      </div>
    </form>
  );
}
