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
- **Zones and dives:** six zones through Thermal Caldera, named rares, leviathan bosses, dive pools, junk items, hazards, and Endless mode.
- **Aquarium:** bonding (every eaten flake advances bond XP regardless of hunger), feeding/foraging, naming, dyes/accessories, selling/donating with confirmations, breeding/morphs, visitors, mastery stars, Whopper records, Museum, multiple tank wings, decor placement, companions, Photo Studio, and fish personalities.
- **Living Ocean:** moon phases, rotating weekly Tide Festivals with a token stall, hourly weather, and charted expeditions for idle fish.
- **PWA:** offline-capable production build with a network-first navigation service worker and cache-first hashed assets.

## Behavior contracts and gotchas

- **Saves stay compatible:** `SAVE_VERSION = 4`, storage key stays `tideglass_save_v3`, and `migrateSave` fills new fields defensively. Corrupt saves are backed up under `tideglass_save_v3_backup_<timestamp>` and a fresh tank starts.
- **Feeding and bonding:** every flake a fish eats grants `FEED_BOND_XP` (6) bond XP regardless of hunger; `AquariumScene` calls `onFishFed(fishUid, bondXpGain, playerXpGain)`. Meaningful meals (`wasHunger < FEED_XP_HUNGER_CAP`, 60) still gate player XP via `feedXpFor` and the immediate bonus pearl drop. Do not re-gate bond progress on hunger.
- **Breeding:** named rares and festival fish cannot breed; legacy eggs are sanitized during migration/hatch.
- **Endless:** requires Expert rank, Deep Trench unlocked, and skill >= 225.
- **Aquarium pearl drops:** live drops must use the same multiplier stack as `calculateTankPearlRate` (decor x level x collection x museum).
- **Derby rollover:** finished but unclaimed derby rewards auto-claim on load and weekly rollover.
- **HUD render key:** `GameUI.render` compares stable state plus selected live ticks. Live updates must not reset a pending sell/donate confirmation or steal focus from a nickname input; nickname drafts survive sheet changes for blur auto-save.
- **Service worker:** bump `CACHE_NAME` in `public/sw.js` when cached/precache behavior changes. Run `npm run build` after source changes so `dist/` stays in sync; the production build output is committed.
- **Security posture:** dev/preview bind loopback, `index.html` has a strict CSP meta tag, the game makes zero third-party requests, and no secrets or API keys belong in the repo.

## Testing notes

- `npm test` runs 16 Vitest files / 318 tests at the current revision. `npm run build` also runs `tsc --noEmit`.
- Tests cover progression, economy, fishing, catalog, feeding/bonding, customization, storage migration, achievements, hatchery, ocean/weather/festivals, drops 4-6, dive smoke, and adviser regression cases.
- For a production smoke check, run `npm run preview` and open <http://127.0.0.1:4173/>. A fresh save should show the Tank HUD with 10 pearls and 4 food, the Fish dock tab should open "Cast Your Line", and casting Shallow Reef should enter the dive with 0 console errors.
- The dev server does not register the service worker; test install/offline behavior with `npm run preview` or another static host.

## Possible next steps

- Drop 7 (Starlight Abyss, selective genetics, Museum gallery, weekly Endless mutators, ambient soundscape/music jukebox) is planned in [docs/roadmap.md](roadmap.md).
- Smaller ideas: onboarding goal chain, extra accessibility polish, shareable photo cards, and further balance passes.
- No known failing tests or open blockers.
