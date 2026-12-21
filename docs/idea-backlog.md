# Idea Backlog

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

## Proposed release assignments

See the [roadmap](roadmap.md#proposed-release-order-after-drop-7) for scope and release checks. Original idea numbers are retained for reference.

| Idea | Proposed drop | Scope |
| --- | --- | --- |
| 1. Continuous tides | 9 | Tide windows, side pools and species weights |
| 2. Tank ecology | 10 | Plant growth, debris and fish groups |
| 3. Lore codex | 11 | Unlockable journal pages |
| 4. Dock NPC storylines | 11 | Three linked quest chains |
| 5. Career prestige | 14 | Optional mastery tracks at the current 525 cap |
| 6. Fishing tournaments | 13 | Local brackets separate from the Derby |
| 7. Gesture casting | 8 | Repair hold charging, add swipe and drag aiming |
| 8. Haptics and notifications | 8 | Optional feedback and an in-game inbox |
| 9. Fish races | 12 | Short races using owned fish |

## Implementation notes

- Save contract: `SAVE_VERSION = 4`, storage key `tideglass_save_v3`. New features must add optional fields
  sanitized in `migrateSave` (`src/storage.ts`).
- `dist/` is a committed production build; keep it in sync with `npm run build` after source changes.
- Mobile intent: game is a Vite + TS + Canvas 2D SPA; store release would need Capacitor. Prefer ideas that
  work in-browser first.
- Mirror the spec format in `docs/content-drops-spec.md` if any idea graduates to a drop.
