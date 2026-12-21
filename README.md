# Tideglass

Tideglass is a cozy, portrait-format browser game about fishing reefs, collecting pearls, and building a living aquarium. It is a single-page Vite + TypeScript + Canvas 2D app that runs the game client-side. There is no backend, account system, environment file, or API key to configure.

| Aquarium | Reef dive |
| --- | --- |
| ![Tideglass aquarium](docs/screenshot-aquarium.jpg) | ![Tideglass reef dive](docs/screenshot-dive.jpg) |

## Quick start

Requirements: Node.js 22.12 or newer (22 LTS recommended, 24 and 26 are also supported) and the npm version bundled with it. Odd-numbered Node releases are not supported by the test runner.

```bash
git clone https://github.com/bigwillyman45/fish-game.git
cd fish-game
npm ci
npm run dev
```

Open the URL printed by Vite, normally <http://127.0.0.1:5173/>. Add `?debug=1` to the URL to show the testing/cheat panel.

On Windows PowerShell, if `npm` is blocked by the execution policy, use `npm.cmd` instead (`npm.cmd ci`, `npm.cmd run dev`).

## Production build and preview

```bash
npm run build
npm run preview
```

Open <http://127.0.0.1:4173/>. `npm run build` type-checks the project and rebuilds the committed `dist/` folder; `preview` serves that build with the service worker enabled. The dev and preview servers listen on loopback only. To test from a phone on a trusted network, run `npm run dev -- --host` explicitly.

## Tests

```bash
npm test
```

The Vitest suite covers progression, economy, fishing, storage migrations, aquarium features, weather/tides, and expeditions. No browser driver or global install is needed.

## How to play

- **Bottom dock:** switch between Tank, Fish (choose a reef zone and cast), the Field Guide, and the Shop. The top HUD shows pearls, supplies, weather, the weekly festival, and Angler rank.
- **Aquarium:** tap a fish to open its card and feed, rename, customize, sell, or donate it. Feeding always advances bond XP, even when the fish is already full; meaningful meals below 60 hunger also grant player XP and a chance at a bonus pearl. Use the Feed and Forage buttons by the tank, the Arrange button to move decor, and the camera button for Photo Mode.
- **Casting.** Choose a zone, then tap for a quick cast or hold for up to one second, drag sideways and release. On a keyboard use Left and Right to aim and hold Space for power. After launch Space returns to Tug. Open Inbox for automatic casting and optional feedback.
- **Tide.** Check the dock forecast before a cast. Each stage lasts 90 minutes. Look for high-water side pools and low-water caches. A dive keeps its starting tide.
- **Harbour.** Plant a cutting in each tank wing under Garden. Sweep debris every 30 minutes. Visit Journal for three stories and their blossom colours. At 525 skill, Legacy offers repeatable crest challenges without resetting your fish.
- **Games.** Enter a Reef Race with an owned fish. Use Up and Down to change lanes, Space for Burst and P to pause. The Harbour Cup uses normal fishing casts over three rounds. Endless casts stay separate.
- **Diving:** drag left or right with a mouse or finger to steer the hook and dodge hazards. Hooking a fish while sinking starts the reel-up; you can hook more fish on the way up until the hook is full. Press Reel to return early.
- **Abilities:** Tug (also `Space`) and Steady (also `Q` or `E`) unlock as you level. Tug also parries leviathan lunges during boss fights.
- **Saving:** progress saves automatically in this browser's `localStorage` under `tideglass_save_v3`. Clearing site data resets the game.

## Project layout

- `src/game.ts` - main game loop, input handling, and state transitions
- `src/gameLogic.ts` - progression and economy rules
- `src/data/` - species, zones, gear, achievements, companions, tanks, weather, and expeditions
- `src/render/` - Canvas renderers for the aquarium, dives, fish, accessories, and Photo Studio
- `src/ui/` - HUD, sheets, and styles
- `src/storage.ts` - versioned save loading, defaults, and migrations
- `src/__tests__/` - Vitest suite
- `public/` - PWA manifest, service worker, and icon
- `dist/` - production build (rebuilt with `npm run build`)
- `docs/` - roadmap, design specs, screenshots, and maintainer handoff

## Documentation

- [docs/handoff.md](docs/handoff.md) - maintainer handoff, architecture notes, and behavior contracts
- [docs/roadmap.md](docs/roadmap.md) - completed content drops and planned Drop 7
- [docs/angler-progression-spec.md](docs/angler-progression-spec.md) - Angler progression design
- [docs/content-drops-spec.md](docs/content-drops-spec.md) - content drop design and acceptance checklist
- [docs/playtest-2026-12-20.md](docs/playtest-2026-12-20.md) - two-agent playtest report: fixed bug log, open items, and prioritized feature recommendations

## Notes

- The game makes no third-party requests and loads no external fonts or scripts.
- The service worker is registered only in the production build, so use `npm run dev` for the fastest iteration or `npm run preview` to test the installed/PWA path.
- `dist/` is committed so the built game can be served directly by any static host.
