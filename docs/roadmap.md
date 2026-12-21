# Tideglass Aquarium — Content & Feature Roadmap

This roadmap tracks Tideglass's completed foundation and planned content drops. All drops preserve save compatibility (`SAVE_VERSION = 4`, storage key `tideglass_save_v3`) via defensive defaults in `src/storage.ts`.

---

## Completed Baseline (Angler Progression + Drops 0–3)

- **Progression & Fishing Profession**: Angler Skill ladder (Apprentice → Artisan → Master, cap 375), Zone Mastery, Reel Line up to 450m, Hook Rig starting at 2 fish/cast (max 8), 4 consumable Lures, 6 permanent Bobbers, Quick Tug & Steady Line abilities, Iron Leader Shield charges, Dock Daily quest, Weekly 10-cast Pearl Derby, and 26 Achievements with equippable Titles.
- **Zones & Species**: 5 Zones (Shallow Reef, Kelp Forest, Sunken Ship, Deep Trench, Coral Cathedral), 26 Field Guide species, 5 Named Rares, 3 weekly Festival species, 5 Leviathans with Trophy drops, Endless Deep Dive (420m), and 6 Dock Junk items.
- **Aquarium, Care & Customization**: Feeding bond progression & Bond tiers, meaningful-meal player XP/pearl bonus, inline renaming in tank popover & roster, Sell confirm protections, 7 Colour Sets (Dyes), 7 Accessories (including None), 12 Decor items (with interactive tap effects), 5 Tank Themes, and Photo Mode.
- **Hatchery & Living Ocean**: 5 Colour Morphs (Natural → Prismatic), egg breeding & cooldowns (Seahorse Carousel speed bonus), Whopper size records (≥1.15×), 6 daily Tank Visitors & Postcards, real-time Moon Phases, rotating weekly Tide Festivals, species Mastery Stars, and the Harbor Museum (milestones to 3,200 fame).
- **Crafting**: Tackle Bench with 5 permanent trophy recipes.

---

## Drop 4 — Thermal Caldera & Harbor Orders *(Completed)*

Focus: deepen late-game diving, add new creature silhouettes, expand cosmetics & decor, and introduce an always-on contract loop that scales with every player's unlocked zones and line depth.

- **Grandmaster Rank & 6th Zone (`Thermal Caldera`)**:
  - Rank 5 (`Grandmaster`), Angler Skill cap raised `375 → 450` (Lv 55, 3,400 pearls).
  - Zone 6: **Thermal Caldera** (`0m – 450m`, Skill 375, 4,200 pearls, 18 species, `8.2×` pearl multiplier) with volcanic rose/obsidian palette.
  - New Hazard: **Thermal Plume** — 3-stage cycle (`dormant → telegraph → erupting`) that only snaps the line while erupting, plus deep Endless spawns below 350m.
- **New Silhouettes, Species, Named Rare & Leviathan**:
  - 2 new fish silhouettes (`octopus`, `turtle`) rendered in tank, dive, and thumbnails with accessory anchor support.
  - 6 new Caldera species (Field Guide grows `26 → 32`): *Cinder Dart*, *Ember Puffer*, *Cinder Dumbo*, *Magma Hatchling*, *Obsidian Manta*, *Solaris Wyrm*.
  - Named Rare: **The Caldera Empress** (mythic octopus, non-breedable, excluded from Field Guide/morph count).
  - Leviathan: **The Magma Sovereign** (dragon, drops `Sovereign Ember Core`, 1,600 pearls & XP).
  - Tackle Bench: **Caldera Anchor** (`ember_core` + 3,000 pearls → Steady Line cooldown `-25%`, duration `+0.8s`).
- **Harbor Orders (Always-On Contract Loop)**:
  - 3 active scaling bounty contracts (`catch_species`, `catch_rarity`, `zone_haul`, `reach_depth`, `dive_pearls`, `trigger_pool`) guaranteed reachable for current unlocked zones and line depth.
  - Rewards scale by zone multiplier (pearls, XP, optional bait/food/lure). Claiming immediately posts a fresh order; non-complete orders can be rerolled for 15 pearls.
  - HUD ready-badge on Angler pill, `Order` highlight badge on Dive Select zone cards, and compact salvaged-junk summary in the Haul sheet.
- **Gear, Junk, Cosmetics, Decor, Themes & Achievements**:
  - 2 new Lures: **Leviathan Bell** (`+10` effective skill, `+32%` boss chance) & **Chum Satchel** (`+1` pool, `+15%` fish size / better Whopper odds).
  - 2 new Bobbers: **Obsidian Bobber** (`+1.0s` Steady Line, `+10%` dive XP) & **Harbor Bell Bobber** (`+5%` dive pearls, `+20%` Harbor Order pearls).
  - 2 new Junk items: *Barnacle Compass* & *Tarnished Locket*.
  - 3 new Dyes (*Ember*, *Abyssal*, *Sakura*) & 3 new Accessories (*Reef Shades*, *Dapper Top Hat*, *Abyssal Halo*).
  - 2 new Interactive Decor items (*Harbor Lantern*, *Mini Caldera Vent* with rising ember bubbles) & 2 new Themes (*Sunlit Kelp*, *Caldera Hearth*).
  - 6 new Achievements (total `26 → 32`): *Tide Sovereign*, *Thermal Caldera Scholar*, *Caldera Sovereign*, *Harbor Contractor*, *Fashion Icon*, *Species Master*.

---

## Drop 5 — Living Aquarium & Reef Companions *(Completed)*

Focus: bring the aquarium alive with passive critters, multi-tank biome curation, custom sandbed layouts, fish personalities, and CSP-safe Photo Studio snapshots.

- **Reef Companions (`src/data/companions.ts`)**: 4 unlockable companions with shop buy/active/rest toggles, custom Canvas vector art, and tap reactions — *Harbor Hermit Crab* (auto-collects resting pearl orbs every `4.5s`), *Reef Cleaner Shrimp* (`-22%` live & offline hunger drain across all wings), *Sunbeam Starfish* (`+8%` tank pearls), and *Deepwater Whale Calf* (gliding deep-backdrop silhouette, `+12%` tank pearls).
- **Multi-Tank Wing System (`src/data/tanks.ts`)**: 3 display wings (*Main Lagoon*, *Coral Sanctuary* `sunset` theme, *Abyssal Gallery* `midnight` theme) with HUD quick-switch pills, cross-wing Roster move controls, background passive pearl accrual & gentle hunger drain, cross-wing visitor/museum/sell/rename support, and shared `Seahorse Carousel` breeding speedup.
- **Drag-to-Arrange Decor & Flip**: Dedicated Arrange Mode (`#btn-arrange` + Shop Decor button) with horizontal sandbed drag (`0.08..0.92`, grab offset & jitter deadzone), mirror-flip (`flipped`), live bubble-emitter & shelter-target updates, per-wing persistence (`decorLayout`), and Reset layout control.
- **Fish Personalities & Social Behaviors**: 4 traits (*Curious*, *Playful*, *Shy*, *Chill*) assigned on catch/hatch with deterministic legacy fallback, displayed as badges in the fish popover & Roster, driving glass-tap interest, schooling cohesion, shelter peeking, cruising tempo, and distinct tap reactions.
- **Photo Studio (`src/render/photoStudio.ts`)**: 4 CSP-compliant offscreen Canvas frames (*Clean*, *Postcard*, *Gilded*, *Glass*) with live preview overlay, optional tank/theme/fish/level/title/date stamp toggle, DPR-aware scaling, `blob:` PNG download, and selection/input isolation while active.
- **Achievements, PWA & Tests**: 6 new achievements (`32 → 38` total: *Reef Buddy*, *Sanctuary Crew*, *Wing Architect*, *Grand Aquarist*, *Tank Designer*, *Tide Photographer*), `public/sw.js` bumped to `tideglass-v4`, and `src/__tests__/drop5.test.ts` coverage.

---

## Drop 6 — Dynamic Weather, Tides & Expeditions *(Completed)*

Focus: bring dynamic ocean rhythms to both the aquarium and dive scenes, expand weekly Tide Festivals with a token stall, and give idle Cove Storage fish a rewarding voyage loop.

- **Hourly Weather Cycles (`src/data/ocean.ts`)**: Deterministic hourly rotation across 5 ocean conditions (*Sunburst*, *Reef Drizzle*, *Biolum Fog*, *Spring Tide*, *Starfall*) with light dive modifiers folded into `buildDiveModifiers`, Canvas ambient overlays in both aquarium and dive renderers, HUD `#weather-pill`, and Living Ocean weather card.
- **6-Festival Rotation & Token Stall**: Expanded weekly Tide Festivals to 6 by adding *Coral Spawning*, *Abyssal Aurora*, and *Crab Migration* (with 3 new festival species: *Polyp Sprite*, *Aurora Kite*, *March Shell*), plus a Festival Token currency earned from dives, dailies, orders, and expeditions and spent across 24 rotating stall offers (4 per festival, with full-stock protection and rank-requirement notes).
- **Charted Expeditions (`src/data/expeditions.ts`)**: 4 timed scouting routes (`15m – 4h`: *Reef Patrol*, *Wreck Salvage*, *Trench Survey*, *Caldera Chart*) for up to 2 idle Cove Storage fish, featuring biome affinity bonuses (`1.4×` pearls/XP, `+1` token, double lures), junk relic salvage, duplicate-protected dye unlocks, fish XP & bond tier-up toasts, live Roster Claim/Recall timer updates, and scout protection guards against selling, moving, donating, or recalling ready hauls.
- **New Dive Pools & Updraft Currents (`src/render/diveRenderer.ts`)**: Added *Thermal Updraft* (speed surge, brief invulnerability, and capped depth boost when below max), *Pearl Geyser* (5-pearl fan with golden pearl + instant pearls), and *Sunken Reliquary* (bonus junk relic + Festival Token that survive snaps).
- **Achievements, PWA & Tests**: 6 new achievements (`38 → 44` total: *Weather Watcher*, *All Weathers*, *Festival Shopper*, *Festival Collector*, *First Expedition*, *Master Navigator*), `public/sw.js` bumped to `tideglass-v5`, and `src/__tests__/drop6.test.ts` coverage.

---

## Drop 7 — Starlight Abyss, Selective Genetics & Endless Mastery *(Implemented locally, pending visual playtest)*

- **7th Zone (`Sunken Astral Reef`, `0m – 600m`)**: New `Celestial` skill rank (cap 525), `jelly` and `whale` silhouettes, 6 new astral species, named rare, and a dual-phase Leviathan fight featuring alternating lunge and pulse telegraphs.
- **Selective Hatchery & Hybrids**: Choose exact parents instead of auto-picking, preview expected species & morph odds before spending food, track a lightweight Family Tree, and discover 3 cross-species *Prism Hybrids*.
- **Interactive Harbor Museum Gallery Room**: Visual gallery view displaying donated specimens and trophies on plinths, extending Museum Fame milestones up to `10,000` fame with exclusive curator decor and dyes.
- **Weekly Endless Mutators & Local Personal Bests**: Deterministic weekly Endless rulesets (e.g., *Swift Currents*, *Double Pools*, *No Shields / 2× Pearls*) with per-mutator personal best tracking.
- **Procedural Cozy Underwater Soundscape & Music Shell Jukebox**: Soft Web Audio ambient ocean beds (gentle currents, distant chimes) toggleable independently of SFX, plus selectable melodies triggered by the *Music Shell* decor.

---

## Drops 8 to 14

Implemented locally. The sections below retain the design targets and release checks. Mobile, keyboard and offline playtests are still pending. The [idea backlog](idea-backlog.md) tracks the original nine ideas. Include the Drop 7 boss, Hatchery and Museum in the narrow-screen playtest.

## Drop 8 | Aim and cast

**First playable slice.** Keep the existing tap for a quick, centred cast. Hold to fill a visible power meter, drag sideways to aim along a projected arc, then release to launch. A short swipe chooses a lane without requiring a full charge. Offer left/right and Space controls plus an optional automatic cast.

1. Separate aiming from the entry animation. The current 0.48-second animation ends before the one-second charge can fill. At the end of the arc the current depth formula also cancels its charge term. Give a full hold a measurable head start within the protected surface area. Keep zone depth and line limits unchanged.
2. Preview the landing point and charge with a moving marker and text. Clamp the landing point inside the water. Cancel a gesture cleanly on pointer loss and ignore extra fingers. Hand control back to steering and Tug after launch.
3. Add optional haptics for full charge and a landed catch, with visual equivalents. Add an in-game inbox for rare catches, completed quests and ready eggs. Group repeats. Leave device notifications off unless explicitly enabled and supported.

**Release checks.** Compare tap, half and full charge at 30 and 60 fps. Verify increasing entry depths, both edge lanes, keyboard parity and no stuck meter. One launch spends one cast. Cancellation, reload and interruption cannot duplicate charges or rewards. Test vibration unavailable and notifications denied.

## Drop 9 | The living tide

**Player loop.** See the tide at the dock, choose a zone with a favourable current, and return at another stage to find a different shoal. Start with Shallow Reef and Kelp Forest before extending to all regular zones.

- Derive low, rising, high and falling stages from a repeating six-hour cycle. Show time to the next stage and the next favourable window in the Field Guide.
- Open temporary side pools at high water and expose caches at low water. Adjust selected species weights without removing the normal population. Keep permanent zone unlocks, weekly festivals and Endless rules independent.

**Release checks.** With a controlled clock, test each boundary, a reload, a clock rollback and a festival overlap. Freeze the tide at launch. Every required species remains obtainable outside its bonus window.

## Drop 10 | Reef gardens

**Player loop.** Grow a plant in each tank wing, observe fish gathering around it and tend the tank for small bonuses. Reuse water clarity, feeding, cleaner roles and existing companions.

- Add three plant stages, visible debris and one-tap cleanup. Explain the cause of low clarity and which resident can help.
- Give compatible fish short schooling and shelter behaviours. Award a capped growth bonus for good care. Avoid permanent losses or compounding penalties while away.

**Release checks.** Compare active and inactive wings over the same elapsed time. Verify plant progress survives moving fish and reloading. Cap offline growth and make repeated cleanup reward-free.

## Drop 11 | Harbour stories and lore codex

**Player loop.** Meet a dock naturalist, a hatchery keeper and a curator. Each gets a three-quest story with a journal entry and a cosmetic at the end.

- Begin with the naturalist asking for a tide observation, a catch and a reef garden visit. Use existing discoveries for collection objectives. Show the next task and its location in the journal.
- Link lore pages to species, places and Museum exhibits. Keep undiscovered endings hidden. Keep stories independent of daily resets and avoid requiring rare catches in a single time window.

**Release checks.** Resume each quest after reload, recognise prior discoveries and grant rewards once. Confirm a missed tide or a weekly reset cannot strand a quest.

## Drop 12 | Reef races

**Player loop.** Choose an owned fish, practise against local rivals and enter a short three-lane race. Steer between current gates and time a limited burst. Offer automatic steering.

- Start with one course and seeded opponents. Normalise speed across species and sizes. Let each fish keep its appearance. Save personal bests per course and assist mode.
- Award ribbons and a capped first-win bonus. Races use no bait or Derby casts and never remove the selected fish from its wing.

**Release checks.** Replay a fixed input sequence at different frame rates. Check touch and keyboard controls, pause, withdrawal, ties and duplicate finish events. A starter fish must be competitive.

## Drop 13 | Harbour Cup

**Player loop.** Enter an eight-angler local fishing bracket against seven seeded rivals. Play three rounds of three casts each to win the cup. Preview scoring and the tiebreak before entry.

- Reuse the race seed and result handling. Score kept catches by rarity and size. Use deepest successful cast for ties, then a single sudden-death cast for each angler until the tie breaks. Give both sides matching conditions.
- Save after each cast and allow practice after elimination. Keep the ten-cast Pearl Derby, Endless records and Cup attempt counters separate. Award a display trophy and seasonal title.

**Release checks.** Resume mid-round, handle a snapped line and test a weekly rollover with an unfinished bracket. Verify identical rival scores after reload and exactly one trophy per winning entry.

## Drop 14 | Celestial legacy

**Player loop.** At 525 Angler Skill, choose a legacy challenge spanning exploration, care or competition. Complete it to earn a permanent crest, a themed relic and a profile display slot.

- Start with optional, repeatable mastery tracks. Reset only the selected track's challenge progress after a clear preview. Preserve fish, family history, purchases, unlocks, collections, records and skill.
- Let players preview the next crest and switch tracks without losing progress. Keep prestige cosmetic so competitive results remain comparable.

**Release checks.** Compare saves before and after enrolment, cancellation and completion. Test old profiles at 450 and 525 skill, interrupted saves and repeated claims. Defer any full career reset to a separate decision.

## Verification for every drop

Keep new save fields optional and validate them during migration. Test old saves and fresh profiles, run the existing TypeScript and game suites, rebuild the production bundle and playtest the affected screens at narrow phone widths. Check keyboard access, offline behaviour and reduced motion where applicable.
