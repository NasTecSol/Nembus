# Frontend run modes: BOFC and POS

This repo has one shared Angular source tree in `apps/frontend`. The Angular
configuration selects which application shell starts; the environment file
selected by that configuration selects the API URL. These are separate
choices.

## Where mode is selected

The mode-to-entry-point mapping is in `apps/frontend/angular.json`:

| Angular configuration | Entry point | Environment | Shell |
| --- | --- | --- | --- |
| `cloud-development` | `src/main.cloud.ts` | `environment.cloud.ts` | BOFC |
| `pos-development` | `src/main.pos.ts` | `environment.pos.ts` | POS |
| `mobile-development` | `src/main.mobile.ts` | `environment.mobile.ts` | Mobile POS |

The `serve` configurations named `cloud`, `pos`, and `mobile` point to those
build configurations. The npm shortcuts are in `apps/frontend/package.json`.
Plain `npm start` uses Angular's default `development` configuration, which
currently uses `src/main.pos.ts`; use the named scripts below to make the mode
explicit. The Wails desktop app also pins POS mode in
`apps/pos-client/wails.json` (`start:pos` watcher and `build:pos` build).

## BOFC commands

Run these from the repository root in separate terminals where indicated.

### BOFC with the cloud backend

The cloud BOFC environment uses `https://nembus.nashrms.com` during development.

```powershell
cd apps/frontend
npm run start:cloud
```

Open `http://localhost:4200`.

### BOFC with a backend and PostgreSQL running locally

The repo's local Docker stack exposes the cloud API on port `3000` and
PostgreSQL on `5432`. `start:cloud:local` enables the frontend proxy in
`apps/frontend/proxy.conf.json`, which forwards `/api` requests to
`http://localhost:3000`.

Terminal 1, from the repo root:

```powershell
docker compose -f docker-compose.dev.yml up --build
```

Terminal 2, from `apps/frontend`:

```powershell
npm run start:cloud:local
```

Open `http://localhost:4200`. For the proxy route to be used, frontend API
requests must be relative `/api/...` paths. The current `environment.cloud.ts`
sets an absolute production `baseUrl`, so verify/fix that configuration before
assuming the proxy is routing those API calls locally. The stack's API itself
is at `http://localhost:3000` and health check at
`http://localhost:3000/health`.

Alternatively, if you run the Go server directly on its default port `8080`,
start it from `apps/cloud-server` with `go run main.go dev` after configuring
`MASTER_DB_URL` in `.env.dev`, then use the direct API URL. Note: the checked-in
proxy targets port `3000`, so that proxy script is for the Docker stack, not the
direct Go server.

## POS commands

### POS desktop app with its local database/backend

The Wails app starts the embedded PostgreSQL database on `5433` and its Gin API
on `8080` once the app setup has been completed. Start the desktop app from
`apps/pos-client`:

```powershell
wails dev
```

This is the full local POS application. Its Wails frontend watcher runs
`npm run start:pos` from the shared `apps/frontend` directory automatically.
For browser-only POS UI development instead, run from `apps/frontend`:

```powershell
npm run start:pos
```

That command only serves the UI; it does not start the local database or API.
The `environment.pos.ts` API URL is `http://localhost:8080` when `isLocalDev`
is false.

### POS desktop app using cloud sync

POS still uses its local database/API for the running register. Its sync and
cloud operations use `CLOUD_URL` (default `https://nembus.nashrms.com` in
`apps/pos-client/internal/config/config.go`). Set `CLOUD_URL` in the
`apps/pos-client/.env` used for local development, then start the app:

```powershell
cd apps/pos-client
wails dev
```

This is local-first POS with cloud synchronization, rather than a separate
cloud-hosted POS frontend mode. The Angular browser POS environment itself
points to `localhost:8080`; it does not have a separate `start:pos:cloud`
configuration today.

## Quick reference

| What you want | Command directory | Command(s) |
| --- | --- | --- |
| BOFC + cloud API | `apps/frontend` | `npm run start:cloud` |
| BOFC + local Docker API/Postgres | repo root and `apps/frontend` | `docker compose -f docker-compose.dev.yml up --build`; then `npm run start:cloud:local` |
| POS desktop + local DB/API | `apps/pos-client` | `wails dev` |
| POS desktop + local DB/API and cloud sync | `apps/pos-client` | Set `CLOUD_URL` in `.env`, then `wails dev` |
| POS browser UI only | `apps/frontend` | `npm run start:pos` |

Cloud server API defaults to port `8080` when run directly (`PORT` in
`apps/cloud-server/internal/config/config.go`). The Docker compose stack
overrides it to `3000`. The Wails POS backend uses `PORT` (default `8080`) and
its embedded DB defaults to port `5433`.
