# Tideglass (fish-game) - maintainer handoff

Tideglass is a cozy, portrait-format browser fishing and aquarium game built with Vite, TypeScript, and Canvas 2D. It has no backend: saves live in browser `localStorage`, and the production build is a static site in `dist/`.

- Fork: <https://github.com/bigwillyman45/fish-game>
- Upstream: <https://github.com/samxamiri/fish-game>
- Default branch: `main` (kept in sync with `tseting`). Fresh clones get the current game.
- Start with the [README](../README.md) for install and run commands.

## Run and verify

Use Node.js 22.12+ (22 LTS recommended, 24 and 26 also supported). The package `engines` field matches Vitest 5's supported Node ranges.

```bash
npm ci
npm run dev                    # http://127.0.0.1:5173/
npm test                       # Vitest
npm run build                  # tsc --noEmit && vite build -> dist/
npm run preview                # http://127.0.0.1:4173/, serves dist/ + service worker
```

- On Windows PowerShell, use `npm.cmd` if the `npm` shim is blocked by execution policy.
- Add `?debug=1` to the URL for the cheat/debug panel (hatch egg, add pearls/XP/skill, refill supplies, unlock gear, force a leviathan, reset daily/derby).
- `npm run dev -- --host` exposes the server on the LAN for phone testing; use it only on a trusted network. The default `npm run dev` and `npm run preview` bind `127.0.0.1` only.

## Architecture

- `src/game.ts` - main loop, mode switches, input routing, and state changes.
- `src/gameLogic.ts` - pure progression/economy rules shared with tests.
- `src/types.ts` - save schema, HUD snapshot, and domain types.
- `src/storage.ts` - versioned save loading, defaults, migration, and corrupt-save backup.
- `src/data/` - catalog and content: species, zones, gear, achievements, companions, tank wings, weather/festivals, expeditions, leviathans, crafting, orders, and hatchery rules.
- `src/render/` - Canvas rendering for the aquarium, dives, fish, accessories, and Photo Studio.
- `src/ui/dom.ts`, `src/ui/styles.css` - DOM HUD, sheets, buttons, and styling.
- `src/audio.ts` - Web Audio sound effects.
- `public/` - PWA manifest, service worker, and icon. `dist/` is the committed production build.
- `src/__tests__/` - Vitest suite.

## Feature status

The current code includes Drops 0-6 plus the Angler progression baseline. See [docs/roadmap.md](roadmap.md) and the specs in `docs/` for the full designs.

- **Angler progression:** skill ranks and training, zone unlocks, lures, bobbers, zone mastery, daily quest, weekly Pearl Derby, achievements/titles, Tackle Bench crafting, Harbor Orders, and the Endless Deep Dive.
- **Zones and dives:** seven zones through Sunken Astral Reef, named rares, leviathan bosses, dive pools, junk items, hazards, and Endless mode.
- **Aquarium:** bonding (every eaten flake advances bond XP regardless of hunger), feeding/foraging, naming, dyes/accessories, selling/donating with confirmations, breeding/morphs, visitors, mastery stars, Whopper records, Museum, multiple tank wings, decor placement, companions, Photo Studio, and fish personalities.
- **Living Ocean:** moon phases, rotating weekly Tide Festivals with a token stall, hourly weather, and charted expeditions for idle fish.
- **PWA:** offline-capable production build with a network-first navigation service worker and cache-first hashed assets.

## Behavior contracts and gotchas

- **Saves stay compatible:** `SAVE_VERSION = 4`, storage key stays `tideglass_save_v3`, and `migrateSave` fills new fields defensively. Corrupt saves are backed up under `tideglass_save_v3_backup_<timestamp>` and a fresh tank starts.
- **Feeding and bonding:** every flake a fish eats grants `FEED_BOND_XP` (6) bond XP regardless of hunger; `AquariumScene` calls `onFishFed(fishUid, bondXpGain, playerXpGain)`. Meaningful meals (`wasHunger < FEED_XP_HUNGER_CAP`, 60) still gate player XP via `feedXpFor` and the immediate bonus pearl drop. Do not re-gate bond progress on hunger.
- **Breeding:** named rares and festival fish cannot breed; legacy eggs are sanitized during migration/hatch.
- **Endless:** requires Expert rank, Deep Trench unlocked, and skill >= 225.
- **Aquarium pearl drops:** live drops must use the same multiplier stack as `calculateTankPearlRate` (decor x level x collection x museum).
- **Derby rollover:** finished but unclaimed derby rewards auto-claim on load and weekly rollover; a Gold reward also grants the `derby_champion` achievement (Champion Bobber + title) on both load and live rollover.
- **Toasts:** all player-facing messages go through `queueToast` (`ToastQueue`, 1.9 s FIFO spacing; idle fires immediately). Queue the main action message before `checkAchievements()` so the achievement toast follows instead of replacing it. `GameUI.showToast` removes any current toast, so do not call it directly next to an achievement check.
- **Fresh profile persistence:** `loadSave()` is a pure read and sets `freshProfile` only when no save key existed. The `TideglassGame` constructor calls `loadAndPersistIfNew()`, which writes a brand-new default save once immediately; corrupt-save backups and unavailable storage must never be overwritten at load.
- **Interrupted casts:** `beginCast` records `save.pendingCast` via `beginPendingCast` before spending bait/stamina/lure/Tide Blessing. `handleDiveFinished` clears it as its first statement for every ending, before rewards persist. On load the constructor calls `refundInterruptedCast` once: it returns exactly the recorded spend clamped to caps, grants no rewards, clears the marker and toasts what came back. `migrateSave` sanitizes the marker defensively; old saves omit it.
- **HUD render key:** `GameUI.render` compares stable state plus selected live ticks. Live updates must not reset a pending sell/donate confirmation or steal focus from a nickname input; nickname drafts survive sheet changes for blur auto-save. Values that tick continuously without changing DOM structure (tank charge %, water clarity text, the pending-pearl Collect pill, the XP bar fill and bare-tank pearls) are patched in place by `updateLiveAquariumTimers` and must stay out of the rebuild key so a feeding burst never destroys the Feed fab or dock under the pointer. Only add a tick to the render key when it changes which elements exist (e.g. Tide Blessing ready, Clean suggestion, badges, hunger count).
- **Service worker:** bump `CACHE_NAME` in `public/sw.js` when cached/precache behavior changes. Run `npm run build` after source changes so `dist/` stays in sync; the production build output is committed.
- **Security posture:** dev/preview bind loopback, `index.html` has a strict CSP meta tag, the game makes zero third-party requests, and no secrets or API keys belong in the repo.

## Testing notes

- `npm test` runs 32 Vitest files / 663 tests at the current revision. `npm run build` also runs `tsc --noEmit`. If a stray `.claude/worktrees` folder exists, use `npx vitest run --dir src` so copies are not collected.
- Tests cover progression, economy, fishing, catalog, feeding/bonding, customization, storage migration, achievements, hatchery, ocean/weather/festivals, drops 4-6, dive smoke, adviser regression cases, ecosystem synergies, fish roles, tank role behaviours, UI clutter, dive juice, and the 2026-12-20 playtest regression files (`cozyLoopPolish`, `workerBFixes`, `batch1Fixes`, `batch2Fixes`).
- For a production smoke check, run `npm run preview` and open <http://127.0.0.1:4173/>. A fresh save should show the Tank HUD with 10 pearls and 4 food, the Fish dock tab should open "Cast Your Line", and casting Shallow Reef should enter the dive with 0 console errors.
- The dev server does not register the service worker; test install/offline behavior with `npm run preview` or another static host.

## Possible next steps

- Drop 7 includes procedural ocean ambience + Music Shell jukebox (`src/soundscape.ts`, `src/audio.ts`) and weekly Endless mutators with per-mutator personal bests (`src/data/mutators.ts`). Sunken Astral Reef unlocks at 450 skill, 24 species and 7,500 pearls. Level 60 adds Celestial training and a 600 m line. The Sidereal Choir alternates lunge and pulse cues on Tug.
- Hatchery previews use the egg roll weights. Three Prism pairs have a 20% hybrid chance. Family records store the two names at breeding time. The Museum displays donations and held trophies, with exclusive rewards at 5,000, 7,500 and 10,000 fame.
- Next check: playtest the new boss, parent selectors and gallery on a narrow touch screen. See [roadmap](roadmap.md).
- Resolved: O-5 (Endless never uses Derby casts; Endless updraft is speed-only) and O-8 (open sheets key a coarse pearl-affordability tier, not raw pearls).
- Cursed pools now require room for their hazards below the grace area and within line reach. The starter 14 m line rolls other pools. Hazards spawn on separate sides when both fit.
- The Derby card shows final standings after completion. Endless hauls explain scoring and show mutator records.
- Next cast shows capacity with bonuses. Each zone card shows starting reach against its floor using the same calculation as the dive. Endless has a fixed line.
- New contracts: hazards never spawn above `HAZARD_GRACE_METERS` (12 m) and at most one eel/barracuda per 9 m window; mutator effects apply to Endless only via `DiveModifiers.mutator`; `ambienceOn`, `musicShellTrack`, `endlessMutatorBests` are optional save fields sanitized in `migrateSave`; `oceanBreezeUntil` is clamped to now + 5 min on load; sheets must not be keyed on raw pearls (`getSheetPearlKey`).

## Drops 8 to 14 integration

- The game opts into manual aiming when starting a dive. Legacy simulations default to automatic entry. Use the casting suite for gesture coverage. Tide effects freeze at launch. The Inbox and tide clock use separate local keys `tideglass_drop8_v1` and `tideglass_tides_v1`.
- The Harbour opens from the tank. Garden timestamps, story pages and crest counters live in the optional `harbour` save field. Plant growth caps at four hours and sweep bonuses at one hour. Each wing owns its bed while water clarity is shared.
- Race and Cup records use the optional `competitions` field. The game submits completed normal casts to the Cup once. Keep the save migration round-trip and the integration test in `src/__tests__/harbour.test.ts` green.
- Check on a narrow touch device before release. Exercise touch cancellation, the dock buttons over fish popovers, keyboard focus, race pause and return, an interrupted Cup round, and disabled notification permissions.
