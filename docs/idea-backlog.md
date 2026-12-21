# Idea Backlog (unverified — needs a model pass before implementation)

Brainstormed 2026-12-21 on top of `docs/roadmap.md` and `docs/handoff.md`.
Status of each idea must be re-checked against the shipped game before any spec is written.
Ideas marked **DUPLICATE/ALREADY SHIPPED** below were found to overlap with existing features during the
handoff reconciliation; treat the "remaining sliver" as the only potentially new part.

## Already shipped (do not re-propose as new)

These ideas from the brainstorm turned out to exist in some form already:

- Aquarium visitors (visiting fish / observers) — shipped
- Photo mode / album — Photo Studio shipped
- Tank themes / layouts — multiple tank wings + decor placement shipped
- Dock weather / dynamic weather — hourly weather + weekly Tide Festivals + moon phases shipped
- Charted expeditions — charted expeditions shipped
- PWA install + offline play — PWA offline build shipped
- Companions — shipped

## Genuinely new candidates (verify each before spec)

1. **Continuous tide system** — tide level that rises/falls over hours on a cycle affecting zone access and
   species pools. Overlap risk: Tide Festivals + moon phases already touch tide-flavour content. Verify what
   the festival/tide hooks actually simulate before proposing.
2. **Tank ecology** — cleaning/waste, plant growth, fish social interactions inside the tank beyond feeding
   bonds. Verify current tank sim scope first.
3. **Lore codex** — world-building entries beyond the 26-species Field Guide. Verify Field Guide structure.
4. **Dock NPC storylines** — recurring dock characters with dialogue arcs and quest chains. Verify what the
   Dock Daily / Derby NPCs (if any) already do.
5. **Career prestige** — reset-ish progression layer (badge/relic system) after Angler cap 375. Verify the
   Angler Skill ladder end-state.
6. **Fishing tournaments** — bracketed events beyond the weekly 10-cast Pearl Derby. Verify Derby scope.
7. **Gesture casting** — swipe/drag cast gestures for touch. New; mobile-relevant.
8. **Haptics + notifications** — vibration and catch/quest notifications. New; mobile-relevant.
9. **Fish races minigame** — competitive minigame using tank fish. Verify no overlap with existing minigames
   (cast/reel, Quick Tug, Steady Line).

## Notes for the verifying model

- Save contract: `SAVE_VERSION = 4`, storage key `tideglass_save_v3`. New features must add optional fields
  sanitized in `migrateSave` (`src/storage.ts`).
- `dist/` is a committed production build; keep it in sync with `npm run build` after source changes.
- Mobile intent: game is a Vite + TS + Canvas 2D SPA; store release would need Capacitor. Prefer ideas that
  work in-browser first.
- Mirror the spec format in `docs/content-drops-spec.md` if any idea graduates to a drop.
- Open playtest items to keep in mind (not part of this backlog): B-4 cursed-pool hazard clamp, "N pts to
  Gold" Derby card wording, mutator record toast-only.