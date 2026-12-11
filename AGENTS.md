# Omikuji Tracker — agent notes

Mobile-first web app (PWA target) to log omikuji slips and tick their predictions off when they come true.
Local-first: no backend, no API key, data stays in the browser's IndexedDB.

Product spec, decisions and roadmap live in the second-brain repo (`active/omikuji-tracker/PRD.md`, `DECISIONS.md`, `CURRENT_STATE.md`), not here.

## Stack
- React 19 + Vite + TypeScript.
- Dexie 4 over IndexedDB (`src/db.ts`): tables `omikuji`, `predictions`, `photos` (photo blobs, ~1600 px JPEG from `src/photo.ts`).
- `dexie-react-hooks` `useLiveQuery` for reactive reads; all multi-table writes go through `saveOmikuji` / `deleteOmikuji` transactions.
- Hash routing (`src/router.ts`) so any static host works.
- PWA: `public/manifest.webmanifest` + `public/sw.js` (registered in production only). Pages are network first, hashed assets cache first; the install step precaches `/` and the assets it links.
- Backup (`src/backup.ts`): `.zip` with `data.json` + `photos/`; import validates the whole file before a single all-or-nothing replace. Bump `FORMAT` when the manifest shape changes.

## Rules
- UI text and code comments in English.
- Changing a Dexie schema means a new `db.version(n)`; never edit an existing version.
- Never keep a photo only as a temporary object URL: store the blob.

## Checks (run before every push)
```bash
npm test        # vitest + fake-indexeddb, data layer
npm run build   # tsc -b + vite build
npm run lint    # oxlint
```
