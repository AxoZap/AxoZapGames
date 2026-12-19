# AxoZap Games

A Cloudflare Pages frontend and Hono Worker API for AxoZap's Geometry Dash demons, using the existing `axozap-games` D1 database.

| Page | Path |
| --- | --- |
| Geometry Dash | `/` |
| Legacy Geometry Dash link | `/gd` redirects to `/` |
| Admin shortcut | `/admin` redirects to `/gd/admin` |
| Geometry Dash admin | `/gd/admin` |

Former `/celeste` links redirect to `https://neutralberry.com/`. Celeste's frontend and API have been retired from this project. Historical D1 tables and migrations are retained.

The frontend calls `axozap-games-backend.peteystillwell.workers.dev/api/gd`. Set `VITE_API_ORIGIN` in Pages if the Worker gets a custom domain.

## Development

```sh
npm install
npm run typegen
npx wrangler d1 execute axozap-games --local --file worker/migrations/0001_create_games.sql
npx wrangler d1 execute axozap-games --local --file worker/migrations/0003_demon_ratings.sql
npm run dev:worker
```

In another terminal, run `npm run dev`. Vite proxies `/api` to the local Worker on port 8787. Local D1 starts empty; the deployed Worker uses the populated remote database.

## Deployment

The `axozap-games` Cloudflare Pages project is connected to this repository's `main` branch. Its build command is `npm run build` and its output directory is `build`. Pushes to `main` deploy the frontend at `gd.axozap.com`.

Deploy the API with `npm run deploy` after authenticating Wrangler. Its binding points to the populated `axozap-games` D1 database.

Cloudflare Access protects `/gd/admin`. The API validates the Access JWT before every admin write and before returning hidden entries. `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` configure this validation, with an optional `CF_ACCESS_AUD_GD` override. The native mod also retains its existing password-authenticated submission endpoint.

Geometry Dash's optional Google Sheets append uses `GOOGLE_SERVICE_ACCOUNT`, `GOOGLE_SHEET_ID`, and `GOOGLE_SHEET_NAME`.

## Personal demon ratings

**My tier** (positive whole number) and **My enjoyment** (0–10, decimals allowed) are optional ratings stored in D1. Add/edit them in the website's admin forms or the Geode mod's submission popup. Blank values mean unrated; clearing a website field removes that rating. Both classic and platformer demons support personal ratings; the website forms require no level ID. Legacy clients that omit these fields preserve existing ratings when editing.

GDDL's final community and personal statistics are archived internally in `gd_gddl_snapshots`. Existing personal submissions seed the local ratings; subsequent edits are independent. The website displays only the locally stored personal tier and enjoyment. It has no live GDDL pull button or API endpoint and makes no requests to GDDL. New levels can be rated locally without a GDDL record.

Before deploying the Worker, apply `worker/migrations/0003_demon_ratings.sql` to the remote database, then finish the one-time GDDL snapshot import before removing the old endpoint. The final snapshot was requested on 2026-11-07. Missing GDDL matches stay blank. Platformer GDDL difficulty tiers are left blank; available enjoyment scores are preserved.

Run `npm run test:ratings` for local D1/API checks, and `npm run build` for frontend and Worker type checks. The updated Windows mod is built from `GD/` and packaged at `GD/build-win/axozap.demon_list_sync.geode`.
