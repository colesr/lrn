# lrn.

A general-purpose flashcards app with real SM-2 spaced repetition
scheduling. Works fully offline in the browser, and optionally syncs
across devices when you sign in.

**Live app:** https://colesr.github.io/lrn/

## Features

- Create any number of decks, each with front/back flashcards
- Real [SM-2](https://en.wikipedia.org/wiki/SuperMemo#Description_of_SM-2_algorithm)
  spaced-repetition scheduling (Again / Hard / Good / Easy grading)
- Fully local-first: all data lives in `localStorage`, no account required
- Optional account (email + password) to sync decks across devices
- Import/export decks as JSON for backup or sharing
- Dark, ocean-themed UI consistent with the WebShark.ai suite

## Architecture

This is a static frontend (plain HTML/CSS/JS, no build step) designed for
GitHub Pages, plus a small sync backend on Cloudflare Workers + D1.

```
/                  Static frontend served by GitHub Pages
  index.html
  styles.css
  js/
    storage.js     Local-first persistence (localStorage) for decks/cards
    sm2.js         SM-2 spaced-repetition scheduling algorithm
    api.js         Fetch wrapper around the lrn-api Worker
    sync.js        Push/pull reconciliation between local storage and the API
    app.js         View routing, rendering, and event wiring

/worker            Cloudflare Worker + D1 sync backend
  src/index.ts     Routes: /api/auth/register, /api/auth/login, /api/me, /api/sync
  src/auth.ts      Password hashing (PBKDF2) and JWT (HS256) via Web Crypto
  migrations/      D1 schema (users, decks, cards)
  wrangler.jsonc   Worker + D1 binding configuration
```

### Sync model

The app is local-first: it works completely offline and never requires an
account. When signed in, `POST /api/sync` accepts any locally-changed decks/
cards plus a `since` timestamp, upserts them (last-write-wins by
`updatedAt`, scoped to the authenticated user), and returns everything
changed server-side since `since` for the client to merge back in.

## Local development

**Frontend** — any static file server works, e.g.:

```bash
python3 -m http.server 8080
```

**Backend** (`worker/`):

```bash
cd worker
npm install
npm run dev              # local dev server
npm run migrate:remote   # apply D1 migrations to production
npm run deploy           # deploy the Worker
```

The Worker requires a `JWT_SECRET` secret (`wrangler secret put JWT_SECRET`)
and restricts CORS to the origins listed in the `ALLOWED_ORIGIN` var in
`wrangler.jsonc`.
