# Tideglass (fish-game) - session handoff

Date: 2026-12-19. Written for any agent or person picking this project up in a
new session. Read this first, then the two design specs.

## Where things live

- Local clone: `C:\Users\Ben\.t3\scratch\2026-12-19-https-github-com-samxamiri-fish-63a0c1bf\fish-game`
- Remote: `https://github.com/samxamiri/fish-game.git` (branch `main`)
- **Nothing has been pushed.** Local `main` is many commits ahead of `origin/main`
  (which is still the single initial commit `27053be`). Push only when the owner
  asks. All work is committed locally; `dist/` is tracked and rebuilt from `main`.
- Specs / design docs in this repo:
  - `docs/angler-progression-spec.md` - WoW-style Angler Skill, lures, bobbers,
    dive pools, junk, named rares, daily, derby, achievements, aquarium bonding,
    interactive decor, photo mode, foundations.
  - `docs/content-drops-spec.md` - Drop 0 fish care/customization, Drop 1 Deeper
    Waters, Drop 2 Tidepool Hatchery, Drop 3 Living Ocean, plus the final
    acceptance checklist.
- Vault handoff: `B:\AI\Vault\Handoffs\2026-12-19 Tideglass fish game.md`.

## Run / verify (Windows PowerShell)

`npm` is blocked by the PowerShell script policy - always use `npm.cmd`.

```
cd C:\Users\Ben\.t3\scratch\2026-12-19-https-github-com-samxamiri-fish-63a0c1bf\fish-game
npm.cmd install --no-audit --no-fund        # only needed in a fresh worktree/checkout
npm.cmd run dev                              # http://localhost:5173/  (Vite dev)
node node_modules/typescript/bin/tsc --noEmit
npm.cmd test                                 # Vitest: 12 files, 173 tests
npm.cmd run build                            # tsc --noEmit && vite build -> dist/
npm.cmd run preview -- --port 4173 --strictPort   # serves dist/ + service worker
```

- `?debug=1` on the URL shows a debug panel: Hatch Egg Now, +100 Pearls, +100 XP,
  Skill +25, Refill Supplies, Unlock All & Max Gear, Force Leviathan Next Cast,
  Complete Daily + Reset Derby.
- Background servers may still be running in hidden windows on this machine:
  dev on 5173 (log `dev-server.log`) and preview on 4173 (`preview-server.log`).
  Both logs are excluded via `.git/info/exclude`; neither is tracked.
- Headless browser test drivers (private headless Edge via `playwright-core`, no
  desktop control) live outside the repo in
  `C:\Users\Ben\AppData\Local\Temp\opencode\tide-e2e\` (`run.js`, `play.js`,
  `edge.js`, `verify.js`, `final.js`, `namecheck.js`, `realinput.js`, `pv.js`).
  They are scratch scripts, not project dependencies; `pv.js` checks the preview.

## What is implemented on `main`

Original repo had a stale `src/game.ts` that crashed on startup; it was first
brought in line with the UI/renderers. On top of that:

- **Angler progression**: Angler Skill 1-375 with trainable caps Apprentice 75 /
  Journeyman 150 / Expert 225 / Artisan 300 / Master 375 (Dock Trainer in Shop ->
  Angler tab); skill-ups only from landed fish (+1/+2/+3 by rarity); zones gated
  by skill (1/75/150/225/300); effective skill = skill + rod bonus + lure; Zone
  Mastery shifts rarity odds, named-rare odds and junk odds. Lures (Glimmer,
  Siren's Charm, Deep Diver, Pearl Magnet), bobbers (Cork, Pearl Magnet, Lantern,
  Ironwood, Salvager, Champion), Dock Daily, weekly Pearl Derby (10 casts, Bronze
  120 / Silver 260 / Gold 450), 26 achievements and equippable titles.
- **Dive content**: 1-2 pools per dive (Bait Ball, Glowing Shoal, Sunken Cache,
  Cursed Pool), junk fishing (6 items), 5 named rares, 5th zone Coral Cathedral
  with eel hazard, 5 leviathan bosses (Tug/Space parry rounds, trophies), Tackle
  Bench crafting (5 permanent recipes), Endless Deep Dive (420m, best score;
  requires Expert rank + Deep Trench unlocked + skill 225).
- **Aquarium**: fish bonding tiers from gated feeding XP, inline renaming in the
  tank popover / roster / Dress Up sheet (Enter/Save or auto-save on blur, Escape
  cancels), Sell and Donate with two-tap confirm for Rare/Mythic, Buddy+,
  Golden/Prismatic, named or dressed fish, dyes + accessories (Dress Up sheet),
  breeding with 3-minute eggs and 5 colour morphs (named rares and festival fish
  cannot breed), Seahorse Carousel and Music Shell decor, tap-interactive decor,
  photo mode (PNG download), +5% tank pearls per completed zone, Harbor Museum
  donations with 5 claimable milestones, mastery stars, Whopper records.
- **Living Ocean**: 8-phase real moon cycle, weekly rotating Tide Festival with
  three temporary species, all folded into `buildDiveModifiers(save, date)`.
- **Foundations**: feed XP gate, hunger drain 0.12/s, save v4 migration
  (`migrateSave`, key stays `tideglass_save_v3`) with corrupt-save backup,
  service worker v2 (network-first navigation), stable sheets, Vitest suite,
  `.gitignore` (node_modules untracked, dist tracked and rebuilt).

## Bug fixes already applied (do not regress)

- Startup crash from stale `game.ts`.
- Mojibake in `src/data/catalog.ts` zone subtitles/depth labels/supply icons.
- Tank-popover Sell confirm ("Sure?") swallowed by HUD state key; then the
  deeper render-key rework so background ticks never cancel a pending confirm or
  take focus from a nickname input; blur now auto-saves nicknames and drafts
  survive sheet changes.
- Angler "Tonight" card now labels Moon vs Festival effects.
- Adviser review fixes: breeding excluded named rares/festival fish (and legacy
  eggs sanitized), Endless gated by Trench unlock + skill 225, collection and
  museum multipliers applied to live aquarium pearl drops, Donate confirm and
  broader fish protection, `morphCount` counts only the 26 Field Guide species,
  Night Owl excludes Endless dives, expired unclaimed derby rewards auto-claim
  during rollover and on load.

## Network / security hardening (2026-12-19)

- Vite dev + preview were bound to all interfaces (`server.host: true`), exposing
  ports 5173/4173 on the LAN (`http://192.168.1.178:5173`). `vite.config.ts` now
  binds both to `127.0.0.1`; both servers were restarted and verified loopback-only
  (LAN IP connection blocked). If LAN/phone testing is ever needed, pass `--host`
  explicitly and only on a trusted network.
- Removed the Google Fonts `<link>` / `preconnect` tags from `index.html`: the
  game now makes zero third-party requests and falls back to the existing system
  font stack (`ui-rounded`, `system-ui`, ...). Fully offline.
- Added a Content-Security-Policy meta tag in `index.html`: `default-src 'self';
  script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
  connect-src 'self' ws: wss:; font-src 'self'; object-src 'none'; base-uri 'self';
  form-action 'none'`. `ws:` is only for Vite HMR in dev. Photo-mode blob download
  and the service worker still work under it (verified headless in dev + preview).
- `npm.cmd audit`: 0 vulnerabilities (vite 6.4.6, vitest 5.1.2, typescript,
  esbuild, rollup). Game code has no fetch/XHR/WebSocket to third parties; the
  service worker only caches same-origin GETs; `escapeHtml` escapes `& < > " '`
  and all nickname output is escaped; no secrets/API keys in the source.
- `dist/` was rebuilt from the last committed source with these changes. Note:
  at ~06:20-06:30 on 2026-12-19 another session was editing this working tree
  concurrently (uncommitted `src/data/orders.ts`, `docs/roadmap.md` and edits to
  several `src/` files, e.g. `HudSnapshot.claimableOrders`); those changes are
  not part of this commit. Run `npm.cmd run build` again after that work lands.

## Branches / worktrees

The agent branches `agent/angler-core`, `agent/angler-ui`, `agent/drop0-care`,
`agent/drop1-deeper-waters`, `agent/drop2-hatchery`, `agent/drop3-living-ocean`
are merged into `main` and still exist with worktrees in sibling folders
(`..\fish-game-agent-core`, `..\fish-game-agent-ui`, `..\fish-game-drop0` ...
`drop3`). They are safe to remove (`git worktree remove <path>` then
`git branch -d <branch>`) if tidying up is requested.

## Not done / possible next steps

- Push local `main` to GitHub when the owner approves (this also delivers the
  rebuilt `dist/`; the owner previously asked about fixing it for others).
- Optional cleanup of merged agent branches/worktrees.
- Content ideas discussed but not built: onboarding chain ("Tide Log" goals),
  additional zones beyond Coral Cathedral, fish tricks/personalities, photo
  share cards, background music, accessibility polish, cloud saves/social.
- No known failing tests or broken features as of this handoff; browser flows
  were verified headlessly (training to Master, Cathedral cast, Endless finish,
  leviathan landing, Gold derby claim, breeding/hatch, visitor tip, museum claim,
  photo download, rename/sell/donate/customize, corrupt-save backup) with zero
  console errors.
