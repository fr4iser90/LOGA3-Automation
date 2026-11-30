# Project

LOGA3 Automation is an all-in-one desktop/local app that **fetches** Zeitprotokoll PDFs from P&I LOGA3 (Playwright), **converts** them to shifts via employer packs/mappings, then **exports `.ics`** or **syncs Google Calendar**. End users work through the GUI (`http://127.0.0.1:3847`); CLI/Docker are for developers. A separate mobile repo exists; PDF-only web UI is at [shift.fr4iser.com](https://shift.fr4iser.com).

## Common commands

```bash
npm install && npx playwright install chromium
npm run gui                          # Web UI on :3847
npm run gui:restart
npm test
npx loga3 fetch --months 2026-05,2026-06 --out ./pdfs
npx loga3 fetch --last 3 --out ./pdfs --open-folder --open-converter
npm run download:last3
npm run download:next3
npm run package:linux                # or package:win / package:desktop
docker compose up -d --build         # GUI on :3847; PDFs → downloads/, settings → data/
```

Optional CLI auth (GUI settings preferred): `cp .env.example .env` and set `LOGA3_BASE_URL` / `LOGA3_USERNAME` / `LOGA3_PASSWORD`.

## For: general

- Own product intent, UX copy, release notes, and “what should we build?” decisions. Hand off to **coding** / **coding_plan** when the work needs file edits, parsers, mappings, Playwright flows, packaging, or debugging runtime behavior.
- Product shape: fetch → convert → calendar; credentials stay local; converter must never receive LOGA3 passwords.
- Employer packs (`krankenhaeuser/` name is historical) cover clinics, public sector, and private employers — not only hospitals.
- Prefer shipping mapping/parser fixes as builtin folders or installable packs over one-off user workarounds when the fix is general.
- Do not invent bash runbooks here; point users at Common commands or delegate implementation.

## For: coding, coding_plan

### Layout

| Path | Role |
|------|------|
| `src/` | Node: fetch automation, GUI server, CLI args, settings, packs, workflow |
| `bin/loga3.js` | CLI entry (`loga3 fetch …`) |
| `gui/` | Browser UI (fetch + convert/calendar tabs) |
| `converter/src/` | Shared PDF → shifts → ICS / Google (ESM, browser) |
| `converter/krankenhaeuser/<id>/` | Builtin employer: `config.json`, `parser.js`, `mappings/…` |
| `data/` | Local settings, installed packs, user-mappings (not for secrets in git) |
| `downloads/`, `logs/` | Runtime PDFs / logs |
| `packs/` | GitHub pack catalog (`manifest.json`) |
| `scripts/` | Desktop packaging |
| `docker/`, `docker-compose.yml` | Containerized GUI |

### CLI / workdir

- Run from **repo root** unless packaging or Docker docs say otherwise.
- Default GUI: host `127.0.0.1`, port `3847` (`LOGA3_GUI_HOST` / `LOGA3_GUI_PORT`).
- Fetch output: `--out` or `LOGA3_DOWNLOADS_DIR` / `downloads/`.
- Portable builds may set `LOGA3_PORTABLE_ROOT` (settings/`.env` relative to that root).
- `--open-converter` opens the local calendar section (`#calendar`).

### Secrets

- Never commit `.env`, real passwords, or tenant-specific credentials. Prefer GUI → `data/loga3-settings.json` (AppImage: `loga3-data/` next to the binary).
- `.env` is optional for developers; mirror `.env.example` only.
- Do not put employer LOGA3 URLs or credentials in committed `loga3-config.js`; keep examples empty / placeholder.
- Converter path must remain credential-free: PDFs and mappings only.
- Do not log or paste passwords, session cookies, or full `.env` contents into PRs/chat.

## For: all

- Language: German UI strings are fine where the product already uses DE; agent docs and new technical comments default to English unless matching nearby code.
- Touch only what the task needs: mapping JSON, parsers, fetch workflow, GUI, packaging — avoid drive-by refactors.
- New employers: follow `converter/krankenhaeuser/README.md` (`config.json` + parser + mappings); optional installable ZIP under `data/packs/`.
- Unknown shift codes: user-mappings under `data/user-mappings/` are local overlays; promote durable fixes into builtin/pack mappings when appropriate.
- Tests before claiming fetch/package fixes: `npm test` (download + desktop stage). Manual GUI check on `:3847` when changing fetch/convert UX.
- Related: mobile → [LOGA3-Automation-Mobile](https://github.com/fr4iser90/LOGA3-Automation-Mobile) / `docs/MOBILE.md`; do not assume this repo’s Node GUI is the mobile stack.
