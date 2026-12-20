# Tideglass: Content Drops 0-3 Specification

Companion to `docs/angler-progression-spec.md`. Four sequential drops are built
on top of the merged Angler build. Each drop is implemented, tested and merged
before the next starts, so every drop can assume the previous ones exist.

General rules for every drop:

- Extend `SaveState` with new fields; keep `SAVE_VERSION = 4` and the storage
  key `tideglass_save_v3`. `migrateSave` in `src/storage.ts` must fill sane
  defaults for older saves (including saves created before this drop).
- Never commit `node_modules`, `.build-check` or logs. `dist/` is tracked and
  rebuilt from source with `npm run build`.
- Keep `node node_modules/typescript/bin/tsc --noEmit`, `npm test` and a
  production build (`node node_modules/vite/bin/vite.js build --outDir .build-check --emptyOutDir`,
  then delete) green. Update existing tests if a deliberate balance change
  moves a number, and add unit tests for new pure logic.
- New pure data tables and helpers live in `src/data/*.ts`; keep renderers and
  `game.ts` thin where practical. `src/ui/dom.ts` is the only UI file.
- All buttons are `<button type="button">`; all user text rendered through
  `innerHTML` is escaped.
- If Windows PowerShell blocks the `npm` shim, use `npm.cmd` for the same commands.

---

## Drop 0 - Fish Care and Customization

### 0.1 Capture multiple fish from the start
- `getHookCapacity(hookLevel)` becomes `2 + hookLevel` (start 2, max 8 at hook
  level 6). Update the Hook Rig upgrade description ("Start with a twin pin
  (2 fish per cast)..."). Existing dive multi-hook logic is unchanged.
- Dive-select header shows the current hook capacity, e.g.
  `Hook 2 fish/cast`, and keep the first-dive hint mentioning hooking several
  fish on the way up.
- Update any tests that assert the old 1-fish start.

### 0.2 Rename directly in the tank
- The selected-fish popover in the tank (opened by tapping a fish) gets an
  inline nickname editor: `<input maxlength="16" placeholder="Nickname">` with
  a Save/Rename button calling `actions.onRenameFish(uid, value)`. Keep typed
  drafts in a Map on `GameUI` so re-renders do not lose them. Popover title
  shows the nickname when present, species name as subtitle.
- Roster renaming (already present) stays.

### 0.3 Sell fish
- Wording everywhere becomes "Sell": roster buttons read `Sell +<value>` (and
  `Sure? +<value>` while confirming). The tank popover gets a Sell button with
  the same value. Protected fish (`fishNeedsReleaseConfirm`) still need the
  second tap within the same open sheet/popover (`confirmReleaseUid`).
- `game.releaseFish` toasts `Sold <name> for +<value> pearls`, clears
  `selectedFish` if that fish was sold and calls `aquarium.clearSelection()`.

### 0.4 Colour sets and accessories
New module `src/data/customization.ts` (pure, imports types only):

```ts
export type DyeId = 'natural' | 'sunset' | 'seafoam' | 'orchid' | 'gilded' | 'frost' | 'midnight';
export type AccessoryId = 'none' | 'pearl_chain' | 'bandana' | 'snorkel' | 'hibiscus' | 'captain_hat' | 'coral_crown';
```

`DYE_LIST` (account-wide one-time pearl unlocks; applying is free):

| id | name | cost | hueShift | satMult | lightMult |
| --- | --- | --- | --- | --- | --- |
| natural | Natural | 0 | 0 | 1 | 1 |
| sunset | Sunset | 25 | +35 | 1.15 | 1.04 |
| seafoam | Seafoam | 25 | -48 | 1.10 | 1.06 |
| orchid | Orchid | 40 | +85 | 1.08 | 1.02 |
| gilded | Gilded | 70 | +18 | 1.40 | 1.12 |
| frost | Frost | 45 | -12 | 0.55 | 1.18 |
| midnight | Midnight | 60 | +160 | 1.10 | 0.72 |

`ACCESSORY_LIST`: none (None, 0), pearl_chain (Pearl Necklace, 30), bandana
(Bandana, 25), snorkel (Snorkel Mask, 35), hibiscus (Hibiscus Clip, 30),
captain_hat (Captain's Hat, 60), coral_crown (Coral Crown, 90). Each has an
`icon`, `description`, `cost`.

Helpers:
- `getDyeDef(id)` / `getAccessoryDef(id)` with safe fallbacks.
- `transformHex(hex, { hueShift, satMult, lightMult })`: hex -> HSL -> shift
  (hue wraps 360) -> sat/light clamped 0..1 -> hex.
- `getDyedSpecies(species, dyeId)` (memoised by species id + dye): returns
  `species` unchanged for natural/missing, otherwise a shallow copy with
  bodyColor, bellyColor, finColor, patternColor and glowColor (if any)
  transformed; eyeColor stays as-is.
- `getAppearanceSpecies(species, appearance: { morphId?: string; dyeId?: DyeId })`:
  a wrapper that applies the dye; Drop 2 extends it to apply morphs first.

Rendering:
- `DrawFishOptions` gains `accessoryId?: string`. `drawFish` draws the accessory
  in local right-facing coordinates (after the body/blush, before `restore`),
  scaled by `r = species.baseSize * scale`:
  - pearl_chain: an arc of 5-7 small glossy pearls across the lower front.
  - bandana: red headband with tiny white dots and a knot tail at the back.
  - snorkel: yellow-rimmed glass mask over the eye plus a snorkel tube going up.
  - hibiscus: five-petal pink flower with a yellow centre near the top of the
    head.
  - captain_hat: navy captain's cap with a dark brim and gold band.
  - coral_crown: golden three-point crown with a pink coral gem.
  Keep coordinates sensible for every fish shape (round, sleek, seahorse, ray,
  etc.). Draw nothing for none/missing.
- `getFishThumbnail(species, unlocked, custom?: { dyeId?: DyeId; accessoryId?: AccessoryId })`
  applies the dye and accessory and includes both in the cache key.
- `AquariumScene`: `SwimFish` stores `dyeId` and `accessoryId`, synced for both
  existing and new swimmers in `syncFish`. Rendering uses the dyed species and
  passes the accessory id. `syncFish` must not respawn a fish when only its
  customization changed.

Save / types:
- `FishInstance`: `dyeId?: DyeId; accessoryId?: AccessoryId`.
- `SaveState`: `ownedDyes: DyeId[]`, `ownedAccessories: AccessoryId[]` (defaults
  `['natural']`, `['none']`).
- `ActiveSheet` adds `'customize'`.
- `UIActions` adds `onCustomizeFish(uid)`, `onSetFishDye(uid, dyeId)`,
  `onSetFishAccessory(uid, accessoryId)`, `onBuyDye(id)`, `onBuyAccessory(id)`.
- `migrateSave` validates fish dye/accessory ids and the owned arrays (drop
  unknown ids, always include natural/none).

Game actions (`src/game.ts`):
- `customizeFish(uid)`: find fish in tank or storage, set `selectedFish`,
  `activeSheet = 'customize'`, syncUI. `onOpenSheet` only clears selection when
  the sheet is non-null and not `'customize'`.
- `setFishDye` / `setFishAccessory`: require owned; `natural`/`none` removes the
  field; dirty, `audio.playTap()`, `aquarium.syncFish(save)`, syncUI.
- `buyDye` / `buyAccessory`: require not owned and enough pearls; deduct, push
  to owned, and if `selectedFish` exists also apply it to that fish; play
  purchase sound, toast `<name> unlocked!`, dirty, `aquarium.syncFish`, syncUI.
- `resetProgress` defaults include the new arrays.

UI:
- Customize sheet (`sheet === 'customize'`, needs `save`, `selectedFish`):
  header `Dress Up · <name>`; large live preview thumbnail of the fish with its
  current dye + accessory; section "Colour Sets" with a swatch grid (each swatch
  is the current fish dyed in that set plus the name; equipped has a selected
  ring; owned/unequipped calls `onSetFishDye(uid, id)`; locked shows a
  `Buy · <cost>` button calling `onBuyDye(id)`); section "Accessories" with a
  similar grid (preview thumbnails with the fish's current dye + that
  accessory, name; locked shows cost and calls `onBuyAccessory(id)`).
- Tank popover: customize thumbnail, nickname title, rename row, bond row,
  Sell button, Customize button (`onCustomizeFish(uid)`).
- Roster: customized thumbnails, a "Customize" button per fish
  (`onCustomizeFish(uid)`), Sell labels per 0.3. Button cluster stays compact
  on 390px.
- The render key includes owned dyes/accessories and the selected fish's
  dyeId/accessoryId so the sheet updates after every action.
- CSS for swatch grids, selected ring, accessory chips, popover action row.

---

## Drop 1 - Deeper Waters

### 1.1 Master rank, deeper line
- `SKILL_RANKS` adds `{ rank: 4, name: 'Master', cap: 375, cost: 1800, requiredLevel: 45 }`.
  `MAX_ANGLER_SKILL = 375`. Every existing helper (training state, migration
  seeding, UI) works for rank 4 automatically.
- `LINE_DEPTH_TABLE = [14, 22, 32, 46, 64, 88, 118, 156, 210, 280, 360, 450]`.
  The `line` upgrade's `tierNames` gains `'Starforged Line'`, `'Leviathan Braid'`
  and `requiredPlayerLevel` covers next levels 1..11 with `[..., 46, 50]` for
  levels 10 and 11.
- Achievements: `master_rank` (rank >= 4: +350 pearls, title "Grand Master
  Angler"). `old_salt` now requires `anglerSkill >= MAX_ANGLER_SKILL`.

### 1.2 Fifth zone: Coral Cathedral
- `ZoneId` adds `'cathedral'`; `ZONE_SKILL_FLOOR.cathedral = 300`.
- `ZONES` appends:
  - id `cathedral`, name `Coral Cathedral`, subtitle `Singing coral halls
    patrolled by electric eels`, depthLabel `0m – 360m`, minLineDepth 210,
    requiredSkill 300, maxDepthMeters 360, unlockCost 2600, requiredSpecies 14,
    hazardType `'eel'`, hazardDensity 0.92, pearlMultiplier 6.5, badgeColor
    `#ff8fd0`, violet/rose water colours (top `#6a3fb8`, mid `#41298c`, deep
    `#1d1550`, wall `#2a1b5e`, highlight `#7a5bd6`, light
    `rgba(255, 205, 245, 0.16)`).
- 6 new species in `SPECIES` (zone `'cathedral'`): 2 common, 2 uncommon, 1
  rare, 1 mythic, spread across shapes with `diveDepthMin` rising from 0.05 to
  0.62 so the 360m line matters. Full `FishSpecies` fields; original names and
  colours. One named rare in `RARE_SPECIES` / `RARE_BY_ZONE.cathedral`.
- New hazard `'eel'`: add to `ZoneDef.hazardType` union and to the dive hazard
  kinds. Model it on barracuda (patrol + lunge) but faster, with a narrower
  body and cyan/yellow electric glow, and include it in `deep_mix` spawns at a
  minority weight. Distinct enough to read on screen.
- Zone scholar achievement `zone_cathedral` (+500 pearls). Collection +5% tank
  bonus already loops `ZONES`.

### 1.3 Leviathans (boss fish) and trophies
New module `src/data/leviathans.ts`:

```ts
export interface LeviathanDef {
  id: string; zone: ZoneId; name: string; title: string;
  trophyId: string; trophyName: string; trophyDescription: string;
  rewardPearls: number; rewardXp: number;
  species: FishSpecies; // big visual (id 'leviathan_<zone>', rarity 'mythic'), not in SPECIES_MAP
}
```

Five bosses, one per zone; ids `leviathan_shallow`, `leviathan_kelp`,
`leviathan_shipwreck`, `leviathan_trench`, `leviathan_cathedral`; names e.g.
The Snapping King, Kelpback Colossus, The Drowned Captain, Abyssal Maw, The
Hymn Seraph. Trophy ids `pincer`, `frond`, `spyglass`, `maw_fang`,
`seraph_feather` with display names. Rewards 150/300/500/800/1200 pearls and
150/300/500/800/1200 XP. `leviathansByZone(zone)`.

Save fields: `trophies: Record<string, number>`,
`leviathansDefeated: Record<string, number>`. `migrateSave` defaults `{}`.

Dive encounter (in `DiveScene`, enabled for normal zone dives; disabled for
Endless):
- 18% chance at dive start that the zone's leviathan lurks (`game` may force
  it once via the debug panel button "Force Leviathan Next Cast", an in-memory
  flag, not a save field).
- When the hook descends past ~65% of maxLinePx the leviathan awakens: it is
  drawn as a large shadowy fish with glowing eyes deeper in the water column
  and a boss bar appears in the dive HUD (`bossName`, `bossStrikes`,
  `bossRounds` added to `HudSnapshot`).
- While reeling, the leviathan tests the angler in 3 rounds. Each round
  telegraphs for 1.5s with a big message like `LEVIATHAN LUNGES — TUG!`.
  Pressing Tug (button or Space, which calls `triggerTug`) during the
  telegraph lands a strike. `triggerTug` during a live telegraph must always
  succeed regardless of the normal Tug cooldown/unlock and must not leave a
  cooldown behind for this parry. Steady Line active slows the telegraph
  timer's drain by its existing time scale.
- A missed telegraph is a failed round: one attached fish is knocked off the
  hook if any (they escape with a splash); otherwise nothing else is lost.
- After 3 rounds: 2+ strikes means the leviathan is subdued and rises with the
  hook; fewer than 2 means it escapes with a taunt message. A subdued boss is
  landed only if the dive finishes un-snapped. Surface/finish: `DiveResult`
  gains `bossId?: string` (landed boss) — when present the game increments
  `leviathansDefeated[bossId]` and `trophies[trophyId]`, adds
  `rewardPearls` (also `totalPearlsEarned`) and grants `rewardXp`, then toasts
  `Leviathan landed! Trophy: <trophyName>`. Boss is not added to the tank and
  takes no hook capacity.
- Haul sheet: if `result.bossId` show a small celebratory line naming the boss
  and trophy. Debug `?debug=1` gains "Force Leviathan Next Cast".

### 1.4 Tackle Bench (crafting)
New module `src/data/crafting.ts`:

```ts
export interface CraftRecipeDef {
  id: string; name: string; description: string;
  trophyId: string; pearls: number;
  tugCooldownMult?: number; poolBonus?: number; pearlMult?: number;
  depthBonusMeters?: number; luckLevels?: number;
}
```

Recipes (each craftable once, account-wide, permanent):
- `tidecaller_rod` Tidecaller Rod - "Tug cooldown reduced by 25%." - trophy
  `pincer` + 400 pearls - `tugCooldownMult: 0.75`.
- `shoal_charm` Shoal Charm - "+1 pool spawns in every dive." - `frond` + 700 -
  `poolBonus: 1`.
- `pearlweave_net` Pearlweave Net - "+10% pearls collected on dives." -
  `spyglass` + 1100 - `pearlMult: 1.10`.
- `abyssal_compass` Abyssal Compass - "+12m line depth on every dive." -
  `maw_fang` + 1600 - `depthBonusMeters: 12`.
- `seraph_bell` Seraph Bell - "+1 luck level in every dive." -
  `seraph_feather` + 2200 - `luckLevels: 1`.

Save field `crafted: string[]` (default `[]`). `DiveModifiers` gains
`tugCooldownMult` (default 1) and `poolBonus` (default 0), both merged in
`buildDiveModifiers(save)` from crafted recipes; `pearlMult`,
`depthBonusMeters` and `luckLevels` multiply/add too. `DiveScene.triggerTug`
uses `tugMaxCooldown * tugCooldownMult` for its cooldown; pool spawning adds
`poolBonus` pools.
UI: Shop -> Angler tab gains a "Tackle Bench" section listing each recipe
(name, description, trophy name and owned count, pearl cost, Craft button ->
`actions.onCraft(recipe.id)`; disabled when crafted, no trophy, or too few
pearls; crafted shows `Crafted`). Also show the player's trophy counts and the
Endless best score. `UIActions` adds `onCraft(recipeId)`.
Guide: a "Leviathans" section listing the five bosses (name, zone, trophy
name, "Landed xN" or "Not yet landed" with a zone hint).

### 1.5 Endless Deep Dive
- `DiveModifiers`/start options accept `endless?: boolean` (or an equivalent
  explicit flag; keep the default false). `game.startEndless()`:
  requires `save.skillRank >= 2`; behaves like a normal cast for bait/stamina
  and lure consumption (1 bait + 1 stamina, consumes the selected lure), uses
  the trench look and species, and starts the dive with `endless: true` and a
  fixed huge line of 420m (ignore the normal zone depth cap while endless).
  No leviathan encounter in endless.
- In endless the water column is deep enough to reach the 420m cap (chunked
  generation as the hook descends is fine, or generating up front); hazard
  density ramps with depth; no special bottom reward is required.
- `DiveResult` gains `endless?: boolean; endlessScore?: number`.
  `getEndlessScore(result) = round(maxDepth + (snapped ? 0 : pearlsCollected +
  bonusPearls + 20 * catches.length + 10 * junkCatches.length))`.
  `game.handleDiveFinished` in endless mode updates `save.endlessBest =
  max(endlessBest, score)` (new field, default 0), toasts on a new record, and
  otherwise applies normal rewards/rules.
- Dive select sheet: add an "Endless Deep Dive" card (available at Expert rank;
  otherwise shows `Expert rank req`), showing best score, description ("420m
  of open water, thickening hazards, score = depth + kept loot. One cast."),
  button `Dive Endless` -> `actions.onStartEndless()`.
- Haul sheet shows the Endless score and best when `result.endless`.

### 1.6 Achievements for Drop 1
`master_rank` (above), `zone_cathedral`, `leviathan_slayer` (any leviathan
defeated: +200 pearls, title "Leviathan Slayer"), `endless_diver`
(`save.endlessBest >= 300`: +100 pearls). `master_angler` automatically
includes the six new species.

---

## Drop 2 - Tidepool Hatchery

New module `src/data/hatchery.ts` for morphs, breeding rules and visitors.

### 2.1 Colour morphs
```ts
export type MorphId = 'normal' | 'pastel' | 'neon' | 'golden' | 'prismatic';
```
`MORPH_LIST`: normal (Natural, 62% base weight, no change), pastel (Pastel,
18, sat `0.68`, light `1.16`, hue `-6`), neon (Neon, 10, sat `1.6`, light
`1.06`, hue `+12`), golden (Golden, 7, hue `+15`, sat `1.35`, light `1.12`,
pearl bonus +5%), prismatic (Prismatic, 3, hue `+125`, sat `1.35`, light
`1.08`, pearl bonus +10%, extra glow). Base weights total 100; parents with a
non-normal morph add +4 weight to that morph when rolling an egg.

- `FishInstance.morph?: MorphId` (absent = normal). `SaveState.morphsDiscovered:
  Record<string, MorphId[]>` (default `{}`) records every morph ever owned per
  species, even after selling.
- Appearance: `getAppearanceSpecies(species, { morphId, dyeId })` applies the
  morph colour transform first, then the dye. Update tank rendering and
  `getFishThumbnail` / popover / roster / customize previews to include morph
  (thumbnails gain an optional morph in their custom param; cache key includes
  it). Hatched morph fish in the tank visibly glow or shimmer (prismatic gets a
  soft sparkle aura in the tank render).
- Pearl output bonus: multiply that fish's contribution in
  `calculateTankPearlRate` and the aquarium pearl drop value by
  `1 + pearlBonusPct/100` (helper `getMorphPearlMultiplier(fish)`).
- Guide: "Morphs (found/total)" section: for each of the 26 species a
  compact row with five chips (one per morph) marked found/unknown; total
  counts distinct species-morph pairs found out of 26 × 5. Keep it compact and
  scrollable.
- Popover/customize sheet show the morph name (e.g. `Golden` badge).

### 2.2 Breeding (Hatchery)
Save fields: `breeding: { parentA: string; parentB: string; startedAt: number;
readyAt: number; babySpeciesId: string; babyMorph: MorphId; babySize: number } | null`
(default null) and `FishInstance.lastBredAt?: number`.
Constants: `BREED_COOLDOWN_MS = 8 * 3600 * 1000` (8h),
`BREED_DURATION_MS = 3 * 60 * 1000` (3 min), `BREED_FOOD_COST = 2`.

- Eligible parent: in `save.tankFish`, bond tier >= 2 (Companion, xp >= 72),
  hunger >= 60, not already the parent of the active egg,
  `now - (lastBredAt ?? 0) >= BREED_COOLDOWN_MS`.
- `startBreeding()`: requires no active egg, at least 2 eligible fish, food >=
  2, and free tank space (`tankFish.length < capacity`). Auto-picks the first
  two eligible fish; deducts 2 food; sets both parents' `lastBredAt = now`;
  rolls the baby: species = 50/50 one parent's species; morph via weights
  above (+4 per non-normal parent morph); size = clamp(avg of parents'
  sizeFactor + random(-0.10..0.12), 0.75, 1.30) rounded to 2 decimals; readyAt
  = now + duration, where duration is 0.75 × BREED_DURATION_MS if
  `save.activeDecor.includes('seahorse_carousel')`. Plays audio, toasts
  `An egg appeared in the hatchery!`, dirty + syncUI.
- `hatchEgg()`: requires an active egg, `now >= readyAt`, and free tank space.
  Creates the baby with `createFishInstance(speciesId, babySize)`, sets
  `morph`, hunger 80, xp 0, pushes to tank, records `morphsDiscovered`, clears
  `breeding`, calls `aquarium.syncFish(save)`, plays a chime, toasts
  `Egg hatched! A <Morph> <Species> joined the tank.`, dirty, checks
  achievements, syncUI. If the tank is full the egg simply waits.
- `refreshTimedStates` does not delete an active egg; parents' cooldowns are
  timestamp-based.
- `UIActions` adds `onStartBreeding()`, `onHatchEgg()`.
- Roster sheet gets a "Hatchery" card: when no egg, shows eligible count and a
  `Start Breeding (2 🥣 · 3 min)` button (disabled with a short reason when
  not possible: need two Companion+ fish, tank full, need 2 food, or already
  hatching); when an egg exists, shows parent names, a progress bar / timer
  text (`Hatching… 1:42` computed at render, or `Ready to hatch!`), and a
  `Hatch Egg` button enabled only when ready and there is room (`Tank full —
  make room` otherwise). Include the ready flag in the render key so the
  button flips when the timer completes; the 0.25s game tick keeps calling
  `syncUI()` so open sheets re-evaluate.
- Debug pane: add a "Hatch Egg Now" button that sets `breeding.readyAt = 0`
  when an egg exists (for testing).

### 2.3 Whopper records
- `WHOPPER_SIZE_FACTOR = 1.15`. A species is a Whopper when
  `save.discoveries[speciesId]?.bestSize >= 1.15` (record already stored).
  Helper `isWhopper(discoveries, speciesId)` and `getWhopperPearlMultiplier`.
- Whopper species give +2% pearls for that species in
  `calculateTankPearlRate` and the aquarium pearl drop value.
- `handleDiveFinished`: the first time a landed catch pushes a species to
  Whopper size, toast `Whopper! <name> reached <size>× — +2% pearls for this
  species.`
- Guide species cards show the stars and a `Whopper` crown marker with best
  size (`Best 1.22×`).

### 2.4 Tank visitors and postcards
`src/data/hatchery.ts` also holds visitors/requests:

- `VISITORS`: 6 named cozy visitors with id, name, icon, greeting line (e.g.
  Marina the Collector, Old Pell the Painter, Tavi the Snorkeler, ...).
- Requests (deterministic per local date via `hashString(dateKey + 'visitor')`):
  - `show_rare`: "Show me a Rare or better fish!" (reward 35)
  - `show_whopper`: "Show me a fish that is 1.15× or bigger!" (any tank fish
    with sizeFactor >= 1.15; reward 45)
  - `show_morph:<pastel|neon|golden|prismatic>`: "I'd love to see a Golden
    morph!" (any tank fish with that morph; reward 60 for pastel/neon, 80
    golden, 100 prismatic)
  - `show_beloved`: "Show me a fish that adores you (Beloved bond)!" (any tank
    fish at bond tier >= 3; reward 55)
  - `show_named_rare`: "Is it true you landed a named rare?" (tank has a
    `RARE_MAP` species; reward 90)
- Save: `visitor: { dateKey, visitorId, requestKind: string, requestTarget?:
  string, rewardPearls: number, claimed: boolean } | null` (filled
  deterministically on load/rollover; `createVisitorState(dateKey)`),
  `postcards: Record<string, number>` (visitorId -> tips claimed count, or an
  array — pick one and be consistent). `refreshTimedStates` rolls a new visitor
  when the date changes.
- `isVisitorRequestMet(save)` pure helper checks the tank contents.
- `claimVisitor()`: requires met && !claimed; adds `rewardPearls` (and
  `totalPearlsEarned`), increments postcards, sets claimed, plays audio,
  toasts `<Visitor> loved the tank! Tip: +N pearls`, dirty, syncUI.
- `UIActions` adds `onClaimVisitor()`.
- UI: Roster sheet top card "Tank Visitor": visitor icon, name, greeting,
  request text, `Tip +N pearls` and `Claim Tip` button (disabled until met &
  unclaimed; shows `Claimed today` after), plus postcard count. Add a
  `stats.visitorTips` or simply count postcards for achievements.

### 2.5 New decor and theme
- `DecorKind` adds `'carousel' | 'shell'`. Append to `DECOR_ITEMS`:
  - `seahorse_carousel` Seahorse Carousel, kind `carousel`, layer front, cost
    700, defaultX 0.5, scale 0.95, requiredLevel 40, pearlBonusPct 8,
    description mentioning +8% pearls and 25% faster breeding while placed.
  - `music_shell` Music Shell, kind `shell`, layer mid, cost 560, defaultX
    0.6, scale 0.9, requiredLevel 36, pearlBonusPct 5, description mentioning
    a tune when tapped (+5% pearls).
- Draw both in `aquariumRenderer.drawDecor` (carousel: striped canopy on a pole
  with two little seahorse riders that bob/rotate with time; shell: spiral
  conch). Tap effects: `DecorTapEffect` gains `'tune'`; shell -> `tune`
  (floating ♪ notes + bubbles, cooldown 20s; game plays a short bubble melody
  via existing audio tones or `playBubble`), carousel -> `bloom` visuals
  (hearts/sparkles, cooldown 60s; no hunger bonus needed — or +5 hunger as
  existing bloom).
- `THEMES` appends `coral_court` Coral Court, cost 1150, requiredLevel 40,
  violet dusk colours (waterTop `#5b3bb5`, waterMid `#3a2a86`, waterBottom
  `#1b1650`, sandTop `#e6c9ee`, sandBottom `#9a78c9`, rayColor
  `rgba(255,214,246,0.16)`).

### 2.6 Achievements for Drop 2
`first_hatch` (a bred egg hatched; +50 pearls; track via
`stats.eggsHatched`), `morph_collector` (12 distinct species-morph pairs
discovered; +150 pearls, title "Morph Artist"), `whopper_hunter` (5 Whopper
species; +100 pearls). Extend `SaveStats` with `eggsHatched`, `visitorTips`,
`fishDonated` defaulting to 0 (migrateSave fills missing stat keys).

---

## Drop 3 - Living Ocean

New module `src/data/ocean.ts` for moon phases, weekly festivals and museum.

### 3.1 Moon phases
`MoonPhaseId = 'new' | 'waxing_crescent' | 'first_quarter' | 'waxing_gibbous' | 'full' | 'waning_gibbous' | 'last_quarter' | 'waning_crescent'`.
`getMoonPhase(date = new Date())`: synodic month 29.530588853 days from a new
moon reference 2000-01-06T18:14:00Z; age = positive modulo in days; index =
`Math.floor((age / synodic) * 8 + 0.5) % 8`.

| id | name | icon | pearlMult | luckLevels | junkPearlMult | namedRareBonus |
| --- | --- | --- | --- | --- | --- | --- |
| new | New Moon | 🌑 | 1 | 0 | 2.5 | 0.006 |
| waxing_crescent | Waxing Crescent | 🌒 | 1.10 | 0 | 1 | 0 |
| first_quarter | First Quarter | 🌓 | 1 | 1 | 1.2 | 0 |
| waxing_gibbous | Waxing Gibbous | 🌔 | 1.15 | 0 | 1 | 0 |
| full | Full Moon | 🌕 | 1.10 | 2 | 1 | 0.006 |
| waning_gibbous | Waning Gibbous | 🌖 | 1.12 | 0 | 1 | 0 |
| last_quarter | Last Quarter | 🌗 | 1 | 1 | 1.5 | 0.003 |
| waning_crescent | Waning Crescent | 🌘 | 1.06 | 0 | 1 | 0 |

- `buildDiveModifiers(save, date = new Date())` folds the moon into
  `luckLevels`, `pearlMult`, `junkPearlMult` and a new `namedRareBonus` field
  on `DiveModifiers` (default 0). In `DiveScene`, named-rare chance becomes
  `min(0.05, getNamedRareChance(mastery) + modifiers.namedRareBonus)`.
- `HudSnapshot` gains `moonPhase: MoonPhaseId` and `festivalId: FestivalId`;
  HUD shows a small `#moon-pill` (icon + name, title = effect text) — e.g. in
  the resource row or beside the Angler pill. Angler tab also describes the
  active moon and festival in a compact "Tonight" card.

### 3.2 Weekly Tide Festival
`FestivalId = 'jelly_bloom' | 'meteor_shower' | 'salvage_tide'`;
`getWeekFestival(date = new Date())` picks `hashString(getWeekKey(date)) % 3`
(use a deterministic rotation that cycles each week).

| id | name | icon | Boon | Temporary species (chance 6% on hooking a fish) |
| --- | --- | --- | --- | --- |
| jelly_bloom | Jellyfish Bloom | 🪼 | +1 pool per dive | `moon_jelly` Moon Jelly (rare, glowing) |
| meteor_shower | Meteor Shower | ☄️ | dive pearls ×1.15 | `star_fry` Star Fry (rare) |
| salvage_tide | Salvage Tide | ⚓ | junk pearls ×2 and junk chance ×1.5 | `cog_crab` Cog Crab (rare) |

- Festival effects fold into `buildDiveModifiers`: `poolBonus += 1` (jelly),
  `pearlMult *= 1.15` (meteor), `junkPearlMult *= 2` (salvage), plus new
  `junkChanceMult` (1 or 1.5) applied to `getJunkChance(mastery)` in the dive.
- Temporary species live in a `FESTIVAL_SPECIES` table (`src/data/ocean.ts`,
  full `FishSpecies` with `festival: true` and rarity `rare`), are merged into
  `SPECIES_MAP` in `catalog.ts` (like `RARE_SPECIES`) so they render in tank,
  roster and haul, but are NOT in `SPECIES` and are NOT written to
  `save.discoveries` (guard in `handleDiveFinished`: skip discoveries for
  `festival` species; count discovered species helper stays correct). They are
  recorded in `save.festivalCatches: Record<string, number>` and added to the
  tank/storage like normal catches. In `attachFish`, after the junk and named
  rare rolls, roll 6% for the week's festival species (isNew = not yet in
  `save.festivalCatches`), with a `FESTIVAL! <name>` label.
- Guide: the nightly/weekly info (moon + festival description + festival
  species caught count) appears in the Guide sheet "Living Ocean" section or
  the Angler "Tonight" card; player-added `festivalCatches` shown there.

### 3.3 Species mastery stars and Harbor Museum
- `getMasteryStars(count)`: 1★ at >=1, 2★ at >=5, 3★ at >=15 catches
  (`save.discoveries[id].count`). Guide species cards show `★★☆` and the
  catch count; named rares/festival species use their own counts or no stars.
- Save fields: `museumFame: number` (default 0), `museumDonated:
  Record<string, number>` (species id -> count, default `{}`),
  `museumClaimed: number[]` (milestone indices, default `[]`).
- `MUSEUM_MILESTONES` in `src/data/ocean.ts`:
  0: 150 fame -> +50 pearls (pearls: 50)
  1: 400 fame -> permanent +3% tank pearls (`tankPearlPct: 3`)
  2: 900 fame -> permanent +5% dive pearls (`divePearlPct: 5`)
  3: 1800 fame -> +100 pearls and the Harbor Curator achievement/title
  4: 3200 fame -> permanent +1 luck level in every dive (`luckLevels: 1`)
  Helpers `getMuseumTankBonusPct(claimed)`, `getMuseumDiveBonusPct(claimed)`,
  `getMuseumLuckBonus(claimed)`.
- `onDonateFish(uid)` / `game.donateFish`: same last-fish guard as selling
  (`tankFish.length + storedFish.length <= 1` refused). Removes the fish, adds
  `round(sellValue * 0.6)` pearls (and totalPearlsEarned), adds `sellValue` to
  `museumFame`, increments `museumDonated[speciesId]` and
  `stats.fishDonated`, clears `selectedFish` if needed and
  `aquarium.syncFish`, plays audio, toasts `Donated <name> to the Harbor
  Museum (+<fame> fame)`, dirty, checks achievements, syncUI.
- `onClaimMuseum(index)` / `game.claimMuseum`: requires index not claimed and
  `museumFame >= threshold`; adds to `museumClaimed`, grants pearls and
  achievement/title for index 3, plays purchase sound, toasts the reward,
  dirty, syncUI.
- Effects wiring: `calculateTankPearlRate` multiplies by
  `1 + getMuseumTankBonusPct(save.museumClaimed)/100`; `buildDiveModifiers`
  adds `divePearlPct` to `pearlMult` and `luckLevels` from museum milestones.
- UI: Roster fish cards gain a `Donate` button (compact, alongside Sell) ->
  `actions.onDonateFish(uid)` (no confirm needed beyond the last-fish rule,
  but show the pearls/fame in a title/tooltip). Guide gains "Harbor Museum"
  section: fame total, milestone rows with threshold, reward text, Claim
  button for reached unclaimed milestones (disabled otherwise), and donated
  species count. Add `onClaimMuseum(index)` and `onDonateFish(uid)` to
  `UIActions`.

### 3.4 Achievements for Drop 3
`museum_curator` (fame >= 1800: +150 pearls, title "Harbor Curator"),
`festival_friend` (catch 3 festival species lifetime — add
`stats.festivalCatches` default 0: +80 pearls), `night_owl` (finish a dive
while the Full Moon is active — track via a save stat `stats.fullMoonDives`
default 0 incremented in `handleDiveFinished` when `getMoonPhase()` is full and
the mode was a normal dive: +60 pearls). Ensure migrateSave fills missing
`stats` keys with 0 for old saves.

---

## Final acceptance checklist (integrator)
- [ ] Drop 0: fresh save shows Hook 2 fish/cast; catching 2 fish in one dive works; popover rename/sell/customize works; dyes & accessories persist and show in tank, popover, roster, customize preview; 7 dyes and 6 accessories + none available; locked ones buy & apply.
- [ ] Drop 1: training to Master and casting in Coral Cathedral works (debug panel); new species appear; eel hazard visible; leviathan encounter can be forced and lands a trophy; Tackle Bench craft changes modifiers; Endless works and records a best score; Guide lists Leviathans; Angler tab lists Tackle Bench.
- [ ] Drop 2: two bonded fish can breed an egg with 2 food, debug hatch creates a morph baby; morphs render and are tracked in Guide; Whopper marker & bonus; daily visitor can be claimed; new decor draws and taps; Coral Court theme selectable.
- [ ] Drop 3: moon pill & festival pill show; Angler Tonight card; festival species can be caught; feeding/selling/donating from roster works; museum milestones claimable; Guide shows mastery stars, morphs, museum.
- [ ] `tsc --noEmit`, `npm test`, production build, fresh-save browser smoke with zero console errors.
