# Tideglass Aquarium — Content & Feature Roadmap

This roadmap tracks Tideglass's completed foundation and planned content drops. All drops preserve save compatibility (`SAVE_VERSION = 4`, storage key `tideglass_save_v3`) via defensive defaults in `src/storage.ts`.

---

## Completed Baseline (Angler Progression + Drops 0–3)

- **Progression & Fishing Profession**: Angler Skill ladder (Apprentice → Artisan → Master, cap 375), Zone Mastery, Reel Line up to 450m, Hook Rig starting at 2 fish/cast (max 8), 4 consumable Lures, 6 permanent Bobbers, Quick Tug & Steady Line abilities, Iron Leader Shield charges, Dock Daily quest, Weekly 10-cast Pearl Derby, and 26 Achievements with equippable Titles.
- **Zones & Species**: 5 Zones (Shallow Reef, Kelp Forest, Sunken Ship, Deep Trench, Coral Cathedral), 26 Field Guide species, 5 Named Rares, 3 weekly Festival species, 5 Leviathans with Trophy drops, Endless Deep Dive (420m), and 6 Dock Junk items.
- **Aquarium, Care & Customization**: Feeding XP gate & Bond tiers, inline renaming in tank popover & roster, Sell confirm protections, 7 Colour Sets (Dyes), 7 Accessories (including None), 12 Decor items (with interactive tap effects), 5 Tank Themes, and Photo Mode.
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

## Drop 5 — Living Aquarium & Reef Companions *(Planned)*

- **Aquarium Critters / Helpers**: Passive companions that live on the sandbed or pass in the background — *Hermit Crab* (auto-collects resting pearl orbs periodically), *Cleaner Shrimp* (slows tank hunger drain), and a rare drifting *Whale Calf* silhouette for atmosphere.
- **Multi-Tank Wing System**: Unlockable 2nd and 3rd themed display tanks so players can curate biome tanks (e.g., Shallow Reef Lounge vs. Thermal Caldera Grotto) instead of shelving favorites in Cove Storage.
- **Drag-to-Arrange Decor & Flip**: Optional layout mode allowing players to drag placed decor horizontally along the sandbed and flip orientation to compose custom scenes.
- **Fish Personalities & Social Interactions**: Subtle species traits (curious, shy, playful) driving schooling clusters, peeking out of driftwood arches, and reacting differently to taps.
- **Photo Studio Frames & Stamps**: Optional decorative borders, date/title stamps, and watermark toggles when saving tank PNG snapshots.

---

## Drop 6 — Dynamic Weather, Tides & Expeditions *(Planned)*

- **Hourly Weather & Tide Cycles**: Deterministic rotating ocean conditions (*Sunburst*, *Reef Drizzle*, *Biolum Fog*, *Spring Tide*, *Starfall*) visually reflected in surface light/rain/fog and granting light dive modifiers.
- **3 New Tide Festivals & Token Shop**: Expand weekly rotation to 6 festivals by adding *Coral Spawning*, *Abyssal Aurora*, and *Crab Migration*, plus a Festival Token currency spent in a rotating cosmetic/lure stall.
- **Charted Expeditions**: Dispatch idle Cove Storage fish on timed scouting voyages (`15m – 4h`) matching biome affinity to return with dyes, lures, salvage relics, and bonus XP.
- **New Dive Pools & Updraft Currents**: Expand dive variety with *Thermal Updrafts* (brief speed/depth surges), *Pearl Geysers*, and *Sunken Reliquary* pools.

---

## Drop 7 — Starlight Abyss, Selective Genetics & Endless Mastery *(Planned)*

- **7th Zone (`Sunken Astral Reef`, `0m – 600m`)**: New `Celestial` skill rank (cap 525), `jelly` and `whale` silhouettes, 6 new astral species, named rare, and a dual-phase Leviathan fight featuring alternating lunge and pulse telegraphs.
- **Selective Hatchery & Hybrids**: Choose exact parents instead of auto-picking, preview expected species & morph odds before spending food, track a lightweight Family Tree, and discover 3 cross-species *Prism Hybrids*.
- **Interactive Harbor Museum Gallery Room**: Visual gallery view displaying donated specimens and trophies on plinths, extending Museum Fame milestones up to `10,000` fame with exclusive curator decor and dyes.
- **Weekly Endless Mutators & Local Personal Bests**: Deterministic weekly Endless rulesets (e.g., *Swift Currents*, *Double Pools*, *No Shields / 2× Pearls*) with per-mutator personal best tracking.
- **Procedural Cozy Underwater Soundscape & Music Shell Jukebox**: Soft Web Audio ambient ocean beds (gentle currents, distant chimes) toggleable independently of SFX, plus selectable melodies triggered by the *Music Shell* decor.
