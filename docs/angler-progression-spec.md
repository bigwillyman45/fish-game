# Tideglass: Angler Progression & Aquarium Life Spec

Status: implemented in this repository alongside this document. This is the
design reference for the WoW-style fishing profession, the new dive and shop
content, and the aquarium-side cozy features.

## 1. Goals

1. **A profession-style fishing ladder.** Angler Skill 1-300 that only grows by
   landing fish, with trainable caps (Apprentice / Journeyman / Expert /
   Artisan) that gate zones, exactly like classic MMO fishing.
2. **Skill that matters beyond a gate.** Effective skill (base + rod + lure)
   above a zone's floor earns Zone Mastery, shifting rarity odds, improving
   named-rare odds and cutting junk odds.
3. **The iconic fishing decisions.** Cast the pool, not open water. Pack a lure
   for the cast. Pick the bobber that fits your dive. Hook junk. Chase one
   named rare per zone.
4. **Reasons to come back.** A deterministic Dock Daily, a weekly 10-cast
   Pearl Derby, and titles/achievements that show off in the HUD.
5. **Aquarium life.** Fish bonding and nicknames from feeding (every eaten
   flake advances bond XP), interactive decor you can tap in the tank, a photo
   mode, and permanent tank pearl bonuses for completing a zone's collection.
6. **A testable foundation.** Fair economy, stable sheets, backed-up saves,
   updatable service worker, debug tools and automated tests.

The single source of truth for numbers and tables is code:
`src/data/fishing.ts` (skill ranks, lures, bobbers, junk, named rares, dailies,
derby) and `src/data/achievements.ts` (achievements and titles). Bonding,
hunger and collection-bonus helpers live in `src/data/catalog.ts`.

## 2. Angler Skill

| Rank | Cap | Training cost | Character level | Zone opened |
| --- | --- | --- | --- | --- |
| Apprentice (0) | 75 | free | 1 | Shallow Reef (skill 1) |
| Journeyman (1) | 150 | 120 pearls | 8 | Kelp Forest (skill 75) |
| Expert (2) | 225 | 350 pearls | 18 | Sunken Ship (skill 150) |
| Artisan (3) | 300 | 900 pearls | 32 | Deep Trench (skill 225) |

- **Skill-ups.** Landing a fish grants +1 (common/uncommon), +2 (rare) or +3
  (mythic/named rare) Angler Skill, clamped to the current rank cap. Junk
  grants none. Show a toast such as `Angler Skill +2  (82/150)`.
- **At cap.** `Skill cap reached (75). Train Journeyman at the Dock Trainer.`
- **Training rule.** `getTrainSkillState(save)` in `fishing.ts` is the single
  source of truth: the next manual requires the current rank's cap to be full
  (`anglerSkill >= cap`), the character-level requirement and the pearl cost.
  `trainSkill()` refuses unless `canTrain` is true; on success it deducts the
  cost, increments `skillRank`, plays the purchase fanfare and toasts the new
  rank name.
- **Zone access.** `ZoneDef.requiredSkill` replaces `requiredLevel` as the
  casting gate. A zone still needs to be unlocked with pearls and discovered
  species as before. `startDive` refuses when `save.anglerSkill` is below the
  zone's floor. Unlocking a zone also requires meeting its skill floor.
- **Effective skill.** `getBaseEffectiveSkill(save) = anglerSkill +
  getRodSkillBonus(level)` where the rod bonus is 0 / 5 / 10 / 15 / 20 at the
  existing rod-rank thresholds (Lv 1 / 6 / 15 / 30 / 45). During a dive,
  `modifiers.effectiveSkill` adds the selected lure's `skillBonus`.
- **Zone Mastery.** `getZoneMastery(effectiveSkill, zone.requiredSkill) =
  min(5, floor(max(0, effectiveSkill - floor) / 25))`. The rarity shift is
  `applyLuckShift(weights, mastery + luckLevels)` (each level: common -4 down
  to a floor of 8, uncommon +1.5, rare +1.6, mythic +0.5).
- **Skill only comes from fish.** Feeding grants character XP, never Angler
  Skill.

## 3. Lures (consumable, one selected per cast)

Defined in `LURE_LIST` (`src/data/fishing.ts`).

| Lure | Cost | Rank | Effect |
| --- | --- | --- | --- |
| Glimmer Lure | 18 | Journeyman | +15 effective skill for the cast |
| Siren's Charm | 30 | Journeyman | +2 luck levels for the cast |
| Deep Diver Lure | 24 | Expert | +8m maximum line for the cast (still capped by zone max depth) |
| Pearl Magnet Lure | 26 | Expert | x1.25 pearls collected in the dive |

- Buying adds one to `save.lures[id]` (no stock cap; each cast consumes one).
- `save.selectedLure` equips a lure for the **next cast**. In the Angler tab
  an owned lure can be toggled on/off; the selection auto-clears when its
  count hits zero or the player cannot afford the required rank.
- `startDive` consumes one unit of the selected lure and computes
  `DiveModifiers` with `buildDiveModifiers(save)`. If none is selected, no
  lure is consumed.

## 4. Bobbers (permanent unlocks, one equipped)

Defined in `BOBBER_LIST`. Defaults: `plain` owned and equipped.

| Bobber | Effect | Source |
| --- | --- | --- |
| Cork Bobber (`plain`) | none | Starter tackle |
| Pearl Magnet Bobber (`pearl`) | dive pearl pickup radius x1.7 | Achievement: Pearl Diver |
| Lantern Bobber (`lantern`) | hazard hit radius x0.8 | Achievement: Legend of the Deep |
| Ironwood Bobber (`shield`) | +1 shield charge at dive start | Achievement: Mythic Hunter |
| Salvager Bobber (`salvager`) | junk salvage pearls x2 | Achievement: Junk Hoarder |
| Champion Bobber (`champion`) | dive pearls x1.1 | Achievement: Derby Champion |

Bobber effects are folded into `DiveModifiers` (`pearlRadiusMult`,
`hazardRadiusMult`, `shieldBonus`, `junkPearlMult`, `pearlMult`).

## 5. Dive content

### 5.1 Pools (1-2 per dive)

Spawned in `generateWaterColumn()` in `diveRenderer.ts` at reachable depths along
the line (not inside the first 15% or last 5% of the water column, and not
overlapping each other or walls). Kinds:

- `bait_ball`: spawns 2-3 extra fish near the pool (common/uncommon weight).
- `glowing_shoal`: rerolls / lifts the rarity of remaining fish below the pool
  (apply `applyLuckShift` with 2 levels when generating fish that would be
  replaced) — simply put, consuming it upgrades nearby deeper fish to better
  rarity odds and spawns 1-2 fresh fish there.
- `sunken_cache`: instant bonus dive pearls (e.g. 4-8 scaled by zone pearl
  multiplier) with sparkle feedback.
- `cursed_pool`: spawns a mythic-eligible fish plus 1-2 extra hazards nearby;
  clearly telegraphed in the render.

Pools are consumed when the hook passes within their radius while descending
or reeling. Draw them as glowing rings/labels so they read on mobile.

### 5.2 Junk

- When the hook would attach a fish, roll `getJunkChance(mastery)` (8% at 0
  mastery down to 2% at 5 mastery, `max(0.02, 0.08 - 0.01 * mastery)`).
- On a junk roll the fish escapes and a junk item (`rollJunk()`) is hooked
  instead. It uses no hook capacity, grants no skill, shows a floating label
  (`Rusty Boot!`), and is collected in `DiveResult.junkCatches`.
- Salvage is kept even if the line snaps later: each junk id adds
  `pearlValue * modifiers.junkPearlMult` pearls (rounded) and increments
  `save.junkCaught[id]` and `stats.junkLanded`.

### 5.3 Named rares

- One per zone (`RARE_SPECIES` / `RARE_BY_ZONE`): Old Barnaby (Shallow Reef),
  Grand Kelp Eel (Kelp Forest), Captain's Ghost Grouper (Sunken Ship), The
  Lantern King (Deep Trench).
- On attaching a fish, with chance `getNamedRareChance(mastery)` (1% + 0.4%
  per mastery level, capped at 3%), the fish is replaced by the zone's named
  rare with size factor 1.0-1.15. It counts as a mythic catch, shows a loud
  `NAMED RARE!` label, and is recorded in `save.namedRares[id] = { count,
  firstAt }` on landing (when the dive is not snapped).
- Named rares live in `SPECIES_MAP` so they render in the tank and roster, but
  not in the 20-species Field Guide list.

### 5.4 Dive modifiers in `DiveScene`

`start(zoneId, save, modifiers = DEFAULT_DIVE_MODIFIERS)`:

- `maxLineDepth = min(zone.maxDepthMeters, getMaxLineDepth(line) + depthBonusMeters)`.
- `shieldMax = getIronLeaderCharges(level) + shieldBonus`.
- Pearl orb pickup radius multiplied by `pearlRadiusMult`; hazard collision
  radii multiplied by `hazardRadiusMult`; pearl orb value and bonus pearls
  multiplied by `pearlMult`.
- Species generation uses `applyLuckShift(weights, mastery + luckLevels)` where
  mastery is computed from `effectiveSkill` and the zone floor.
- `DiveScene.start(zoneId, save)` with no third argument keeps the old
  behavior (`DEFAULT_DIVE_MODIFIERS`).
- On finish, `DiveResult` includes `junkCatches` and `snappedWithMythic`
  (true when snapped while `attached` included a mythic-rarity fish).

## 6. Dock Daily

One quest per local calendar date (`getDateKey()`), chosen deterministically by
`pickDailyQuestId(dateKey)` from `DAILY_QUEST_LIST`:

| Id | Text | Target | Reward |
| --- | --- | --- | --- |
| `land_fish_3` | Land 3 fish on dives. | 3 | +25 pearls, +2 bait |
| `land_rare_1` | Land a Rare or better fish. | 1 | +40 pearls, +1 Glimmer Lure |
| `collect_pearls_25` | Collect 25 pearls on dives. | 25 | +30 pearls, +2 food |
| `land_fish_6` | Land 6 fish on dives. | 6 | +45 pearls, +1 Siren's Charm |

- `save.daily = { dateKey, questId, progress, claimed }`. On load and on each
  HUD tick, if `dateKey !== getDateKey()` reset with `createDailyState()`.
- Progress is updated in `handleDiveFinished` from kept catches/pearls:
  `land_*` by landed fish count (snapped dives land none), `collect_pearls_*`
  by kept dive pearls (`pearlsCollected + bonusPearls`, 0 on a snap).
  `land_rare_1` accepts rare, mythic and named rare catches.
- Claim button is enabled when `progress >= target && !claimed`; claiming adds
  the rewards, marks `claimed = true`, shows a toast and saves.

## 7. Weekly Pearl Derby

- Constants in `src/data/fishing.ts`: `DERBY_CASTS = 10`, `DERBY_TIERS`
  (Bronze 120, Silver 260, Gold 450).
- `save.derby = { weekKey, active, castsUsed, score, bestScore, rewardTier,
  rewarded }`. The week key is the local date of that week's Monday
  (`ensureDerbyWeek` resets weekly fields when the week rolls over and keeps
  `bestScore`).
- Enter from the Angler tab: sets `active = true`, `castsUsed = 0`,
  `score = 0`, `rewardTier = 0`, `rewarded = false`.
- While active, each finished dive adds
  `getDerbyDiveScore(result) = pearlsCollected + bonusPearls + 20 * catches
  + 10 * junkCatches` and increments `castsUsed`. On the 10th cast: `active =
  false`, `bestScore = max(bestScore, score)`, `rewardTier =
  getDerbyTier(score)`.
- Rewards are claimed with the Claim button in the Angler tab:
  - Bronze: 40 pearls + 2 bait
  - Silver: 120 pearls + 1 Glimmer Lure
  - Gold: 300 pearls (+ Champion Bobber and title, via the `derby_champion`
    achievement, which checks `derby.rewardTier >= 3`)
- A player may enter once per week; resets the following Monday.

## 8. Achievements and titles

`ACHIEVEMENTS` in `src/data/achievements.ts`: first catch, rank trainings,
Old Salt (skill 300), the four zone scholars (all 5 species; each also
permanently adds +5% tank pearls through `getCollectionPearlBonus`), Mythic
Hunter, Pearl Diver, Junk Hoarder, Legend of the Deep, The One That Got Away,
Derby Champion and Master Angler.

- On every state change `game.checkAchievements()` unlocks any satisfied
  achievement not yet in `save.achievements` (id -> timestamp), grants its
  pearls and bobber, shows `Achievement unlocked: <name>` (plus any bobber or
  title mention) and saves. On load a silent pass records anything already
  satisfied without spamming toasts.
- Titles are the achievements with a `title` field (`TITLES`, `TITLE_MAP`).
  Any unlocked title can be equipped as `save.equippedTitle`; the HUD shows it
  under the level badge.

## 9. Aquarium-side features

### 9.1 Fish bonding and nicknames

- `fish.xp` grows every time a fish eats: each eaten flake grants
  `FEED_BOND_XP` (6) bond XP regardless of the fish's hunger, so feeding a fish
  at any hunger visibly advances its bond tier. The aquarium calls
  `onFishFed(fishUid, bondXpGain, playerXpGain)` for every eaten flake.
- Meaningful meals still gate the extras: `feedXpFor(wasHunger)` returns 6
  player XP when `wasHunger < 60`, else 0, and only meaningful meals can drop
  the immediate bonus pearl. A full fish still eats flakes, gains hunger and
  bond XP, but grants no player XP or bonus pearl for that flake.
- Bond tiers (`BOND_TIERS`): New Friend 0 XP, Buddy 24 (+5%), Companion 72
  (+10%), Beloved 144 (+18%), Soulmate 240 (+28%). Bonus applies to that
  fish's pearl output in `calculateTankPearlRate` and in the aquarium pearl
  drops (multiply by `getBondPearlMultiplier(fish)`).
- Roster cards and the selected-fish popover show the bond tier, a progress
  bar to the next tier, the active bonus, and a nickname if set.
- Renaming: roster gives an inline input (max 16 chars) plus a Save button
  (no `window.prompt`). Names are trimmed, empty clears the nickname, and all
  rendered names are HTML-escaped. Draft edits survive UI rebuilds.
- Release confirm: any fish with `fishNeedsReleaseConfirm(fish)` (Buddy+ bond
  or Rare/Mythic species) needs a second tap on the release button
  (`Sure? +<value>`) within the same sheet; any other rebuild/re-render of
  the sheet resets the pending confirm.

### 9.2 Interactive decor

Tapping a placed decor item in the tank (hit test around its `defaultX` foot
on the sand) calls `AquariumCallbacks.onDecorTapped(decorId)`. The game applies
a per-decor cooldown (memory only) and returns a `DecorTapResult`:

| Decor kinds | Effect key | Result | Cooldown |
| --- | --- | --- | --- |
| `pearl_clam` | `pearl` | Spawns a collectable pearl orb beside the clam worth `clamp(round(calculateTankPearlRate(save) * 0.25), 4, 40)` | 45s |
| `coral_fan`, `brain_coral`, `anemone` | `bloom` | All tank fish gain +5 hunger (capped) and a happy bubble; hearts/sparkles around the decor | 60s |
| `volcano` | `bubbles` | A burst of bubble particles and sparkles | 15s |
| `crystal`, `ruins`, `anchor`, `driftwood`, `kelp` | `sparkle` | Gentle sparkles and bubbles | 15s |

When on cooldown the callback returns `triggered: false` with a short
`message` that the game shows as a toast. The renderer draws the particles,
floating text and (for `pearl`) the pearl orb. Decor tapping is checked after
pearls and fish, before empty-tank feeding, so it never steals fish taps.

### 9.3 Photo mode

A camera button in the aquarium HUD hides the HUD, actions, popover and dock
and shows a small bar with **Save Photo** and **Exit**. Save Photo exports the
game canvas as a PNG download (`tideglass-tank-<timestamp>.png`) using
`canvas.toBlob`; Exit restores the HUD. Purely UI-side in `dom.ts`.

### 9.4 Collection bonus

Each fully discovered zone adds a permanent +5% to tank pearl rate through
`getCollectionPearlMultiplier(save.discoveries)` in `calculateTankPearlRate`.
Shown in the Field Guide zone headers.

## 10. Foundations included in this change

- **Feeding rewards** (`FEED_BOND_XP`, `feedXpFor`) as described above: bond XP
  on every eaten flake, with player XP and bonus pearls gated to meaningful meals.
- **Hunger tuning.** `HUNGER_DRAIN_PER_SEC = 0.12`, `HUNGRY_THRESHOLD = 35`
  defined once in `catalog.ts` and used everywhere. Starter fish hunger is 90.
  Offline hunger drain is 0.2 per capped minute (max -48).
- **Stable sheets.** While a sheet is open, pending-pearl changes do not
  rebuild the UI; the Collect pill updates through a live ref. Sheet scroll
  position is saved and restored across rebuilds. Roster hunger bars update
  through live refs instead of rebuilds.
- **Save safety.** `migrateSave(parsed)` (pure) validates numbers with
  `Number.isFinite`, filters ids against catalog maps, fills missing fish
  fields, bumps `version` to 4 while keeping the storage key
  `tideglass_save_v3`, and seeds `anglerSkill` / `skillRank` from unlocked
  zones (trench -> 226/Artisan, shipwreck -> 151/Expert, kelp -> 76/Journeyman,
  otherwise 1/Apprentice). If parsing throws or the payload is not an object,
  `loadSave` copies the raw string to `tideglass_save_v3_backup_<timestamp>`
  before falling back to defaults and reports the backup key so the game can
  toast about it.
- **Service worker.** `CACHE_NAME` bumped to `tideglass-v2`. Navigations are
  network-first with cache fallback (and cache update on success); hashed
  `/assets/` requests are cache-first; everything else is network-first with
  cache fallback.
- **Repo hygiene.** `.gitignore` covers `node_modules/`, `*.log`,
  `.build-check/`, `coverage/`; `node_modules` is untracked. `dist/` stays
  tracked and is rebuilt from source. `npm test` runs Vitest.
- **Debug panel.** With `?debug=1` (dev or preview), a small fixed panel
  appears with: +100 pearls, +100 XP, Skill +25, Refill supplies, Unlock all
  zones & max gear, and Complete daily + reset derby. Never shown without the
  query parameter.
- **Release confirm** for Rare/Mythic or Buddy+ fish (section 9.1).

## 11. UI map

- **Shop tab `angler`** ("Angler"), between Gear and Decor, rendered by
  `fillAnglerTab` in `dom.ts`:
  1. Rank card: rank name, skill `X / cap`, progress to cap, rod bonus,
     mastery note, next manual cost + level requirement and a Train button
     (disabled with reason when not eligible), plus a "cap reached" hint.
  2. Dock Daily card: quest title/description, progress bar `n / target`,
     reward text and Claim button (disabled unless complete and unclaimed).
  3. Pearl Derby card: status (not entered / active with casts left and
     running score / finished with tier), best score, tier thresholds, Enter
     button, Claim reward button when finalised and not yet rewarded.
  4. Lures list: icon, name, description, owned count, cost, Buy button
     (disabled when rank or pearls insufficient), Equip / Unequip next-cast
     toggle for owned lures.
  5. Bobbers list: all six, locked ones show their source hint, owned ones
     have an Equip button, equipped one is marked.
- **HUD (aquarium):** compact Angler Skill pill (rank name, `skill/cap`,
  "Train!" hint when at cap and the next manual is affordable) that opens
  Shop -> Angler; equipped title line under the level badge; camera button
  for photo mode.
- **Field Guide sheet:** an Achievements section (unlocked state, reward, and
  Equip/Unequip buttons for earned titles), per-zone completion bonus text,
  a Named Rares section (4 entries, found state), and a Dock Junk collection
  section (6 entries, found state with count and flavor).
- **Dive select sheet:** zone cards show `Skill <n>` requirement badges,
  "Need Skill <n>" disabled CTA and skill-locked styling; header notes a
  selected lure and an active derby ("Derby cast n/10").
- **Roster & fish popover:** bond tier, bond bar, nickname display/editor,
  confirm-to-release for protected fish, live hunger bars.
- **Photo mode:** see 9.3.
- **Haul sheet (optional nicety):** if the dive salvaged junk, a small line
  lists the junk items.

## 12. Verification

Automated (Vitest, `npm test`):

- `storage`: `migrateSave` on old v3 shapes, missing fish fields, invalid
  ids, NaN pearls, skill seeding per unlocked zone; `loadSave` with a stubbed
  localStorage backing up garbage JSON and returning defaults; round-trip of a
  fresh v4 save.
- `catalog`: `feedXpFor` boundaries (59 -> 6, 60 -> 0), `FEED_BOND_XP`, bond
  tiers, bond pearl multiplier, collection bonus.
- `feedingBond`: a full fish and a hungry fish both advance bond XP when they eat
  a flake; only the hungry fish also grants meaningful-meal player XP.
- `fishing`: rank caps and next-rank data, rod bonus thresholds, mastery,
  `applyLuckShift` bounds, `getJunkChance`, `getNamedRareChance`, daily
  determinism per date key, derby week key / rollover / tiers / dive score,
  `buildDiveModifiers` for lures and bobbers.
- `achievements`: each achievement check on positive and negative fixtures.
- `economy`: with `feedXpFor` and hunger drain, 10 simulated minutes of feeding
  one fish yields far less XP than 10 typical shallow dives.
- `game` logic helpers where practical (skill-up application, junk salvage,
  derby scoring).

Manual / browser (Playwright against the dev server):

1. Fresh load renders the tank with the new HUD (skill pill, no console
   errors).
2. Feed, forage, open Shop -> Angler: Train disabled at skill 1 with level
   hint; buy a lure requires rank; daily card shows progress; derby Enter
   works.
3. With `?debug=1`: Skill +25 to cap, Train Journeyman, then cast in Kelp
   Forest; a dive shows pools/junk/pearls, Reel works, haul returns, skill
   toasts, derby score updates.
4. Tap decor (pearl_clam spawns a pearl), rename a fish, photo mode saves.
5. Open a sheet and wait for pending pearls to change: the sheet does not jump
   or lose scroll.
6. `vite build` + `vite preview`: service worker registers, navigation is
   network-first and a rebuilt `index.html` is picked up on reload.

## 13. Non-goals / deferred

- Backend, accounts, cloud saves, leaderboards (the derby is local).
- Standalone weather system, onboarding chain, music, extra zones.
- Drag-to-arrange decor (tapping decor is the interaction in this slice).
