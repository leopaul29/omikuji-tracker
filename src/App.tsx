import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RANKS, daysSince, db, deleteOmikuji, toggleFulfilled, type Omikuji, type Prediction } from './db';
import { BackupScreen } from './BackupScreen';
import { OmikujiForm } from './OmikujiForm';
import { go, replace, useRoute } from './router';
import { usePhotoUrl } from './usePhoto';

const rankEn = (ja?: string) => RANKS.find(([j]) => j === ja)?.[1];
const fmtDate = (d: string) => new Date(`${d}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

export default function App() {
  const route = useRoute();
  const detail = route.match(/^\/o\/(\d+)$/);
  const edit = route.match(/^\/o\/(\d+)\/edit$/);
  const tab = route === '/predictions' ? 'predictions' : route === '/' ? 'journal' : null;

  return (
    <div className="app">
      <main>
        {route === '/new' ? <OmikujiForm />
          : route === '/backup' ? <BackupScreen />
          : edit ? <OmikujiForm key={edit[1]} id={Number(edit[1])} />
          : detail ? <Detail id={Number(detail[1])} />
          : tab === 'predictions' ? <Predictions />
          : <Journal />}
      </main>
      {tab && (
        <nav className="tabs" aria-label="Main">
          <a href="#/" aria-current={tab === 'journal' ? 'page' : undefined}>Journal</a>
          <a href="#/new" className="add" aria-label="New omikuji">＋</a>
          <a href="#/predictions" aria-current={tab === 'predictions' ? 'page' : undefined}>Predictions</a>
        </nav>
      )}
    </div>
  );
}

function Journal() {
  const list = useLiveQuery(() => db.omikuji.orderBy('drawnAt').reverse().toArray());
  const preds = useLiveQuery(() => db.predictions.toArray());
  if (!list || !preds) return null;
  return (
    <>
      <div className="row between">
        <h1>御籤 Journal</h1>
        <a className="btn ghost" href="#/backup">Backup</a>
      </div>
      {list.length === 0 && (
        <div className="empty">
          <p>No omikuji yet.</p>
          <a className="btn primary" href="#/new">Log your first omikuji</a>
        </div>
      )}
      <ul className="cards">
        {list.map((o) => <Card key={o.id} o={o} preds={preds.filter((p) => p.omikujiId === o.id)} />)}
      </ul>
    </>
  );
}

function Card({ o, preds }: { o: Omikuji; preds: Prediction[] }) {
  const url = usePhotoUrl(o.photoId);
  const done = preds.filter((p) => p.completedAt).length;
  return (
    <li>
      <a className="card" href={`#/o/${o.id}`}>
        {url ? <img src={url} alt="" /> : <div className="thumb-empty">籤</div>}
        <div className="card-body">
          <div className="card-top">
            <strong>{o.shrine}</strong>
            {o.rank && <span className="rank" title={rankEn(o.rank)}>{o.rank}</span>}
          </div>
          <span className="muted">{[o.location, fmtDate(o.drawnAt)].filter(Boolean).join(' · ')}</span>
          {preds.length > 0 && (
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={preds.length} aria-valuenow={done}
              aria-label={`${done} of ${preds.length} predictions fulfilled`}>
              <span style={{ width: `${(done / preds.length) * 100}%` }} />
            </div>
          )}
          {preds.length > 0 && (
            <small className="muted" aria-hidden>{done}/{preds.length} fulfilled</small>
          )}
        </div>
      </a>
    </li>
  );
}

function Detail({ id }: { id: number }) {
  const o = useLiveQuery(() => db.omikuji.get(id), [id], null);
  const preds = useLiveQuery(() => db.predictions.where({ omikujiId: id }).sortBy('order'), [id]);
  const url = usePhotoUrl(o?.photoId);
  if (o === null || !preds) return null;
  if (!o) return <div className="empty"><p>This omikuji no longer exists.</p><a href="#/">Back to journal</a></div>;

  async function remove() {
    if (!confirm(`Delete the omikuji from ${o!.shrine} and its ${preds!.length} predictions?`)) return;
    await deleteOmikuji(id);
    replace('/');
  }

  return (
    <article className="detail">
      <div className="row between">
        <button className="btn ghost" onClick={() => (history.length > 1 ? history.back() : go('/'))}>← Back</button>
        <a className="btn ghost" href={`#/o/${id}/edit`}>Edit</a>
      </div>
      {url && <img className="hero" src={url} alt={`Omikuji from ${o.shrine}`} />}
      <h1>{o.shrine} {o.rank && <span className="rank big" title={rankEn(o.rank)}>{o.rank}</span>}</h1>
      <p className="muted">{[o.location, fmtDate(o.drawnAt), rankEn(o.rank)].filter(Boolean).join(' · ')}</p>
      {o.notes && <p className="notes">{o.notes}</p>}

      <h2>Predictions</h2>
      {preds.length === 0 && <p className="muted">No predictions. <a href={`#/o/${id}/edit`}>Add some</a>.</p>}
      <ul className="checklist">
        {preds.map((p) => <Check key={p.id} p={p} drawnAt={o.drawnAt} />)}
      </ul>

      <button className="btn danger" onClick={remove}>Delete omikuji</button>
    </article>
  );
}

function Check({ p, drawnAt, source }: { p: Prediction; drawnAt: string; source?: Omikuji }) {
  return (
    <li className={p.completedAt ? 'done' : ''}>
      <label>
        <input type="checkbox" checked={!!p.completedAt} onChange={() => toggleFulfilled(p.id)} />
        <span>
          <span className="text">{p.text}</span>
          {p.completedAt && <small className="took">Came true {plural(daysSince(drawnAt, p.completedAt))} after drawing</small>}
        </span>
      </label>
      {source && (
        <a className="tag" href={`#/o/${source.id}`}>{[source.shrine, source.location, fmtDate(source.drawnAt)].filter(Boolean).join(' · ')}</a>
      )}
    </li>
  );
}

type Filter = 'pending' | 'fulfilled' | 'all';

function Predictions() {
  const [filter, setFilter] = useState<Filter>('pending');
  const omikuji = useLiveQuery(() => db.omikuji.toArray());
  const preds = useLiveQuery(() => db.predictions.toArray());
  if (!omikuji || !preds) return null;
  const byId = new Map(omikuji.map((o) => [o.id, o]));
  const shown = preds
    .filter((p) => filter === 'all' || (filter === 'fulfilled') === !!p.completedAt)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0) || byId.get(b.omikujiId)!.drawnAt.localeCompare(byId.get(a.omikujiId)!.drawnAt) || a.order - b.order);

  return (
    <>
      <h1>Predictions</h1>
      <div className="chips" role="group" aria-label="Filter">
        {(['pending', 'fulfilled', 'all'] as Filter[]).map((f) => (
          <button key={f} className={`chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f[0].toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="empty">{filter === 'fulfilled' ? 'Nothing has come true yet.' : 'No predictions here.'}</p>}
      <ul className="checklist">
        {shown.map((p) => {
          const o = byId.get(p.omikujiId)!;
          return <Check key={p.id} p={p} drawnAt={o.drawnAt} source={o} />;
        })}
      </ul>
    </>
  );
}
