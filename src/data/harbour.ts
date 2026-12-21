import type { SaveState, TankId } from '../types';
import { SPECIES_MAP, PRISM_PAIRS } from './catalog';
import { getSpeciesTankRole, isWellFed } from './fishRoles';
import { getTankWingSnapshot } from './tanks';
import { restoreWaterQuality } from './ecosystem';

export const HOUR = 3600000;
export const tracks = ['Soundings','Stewardship','Regatta'] as const;
export const relics = ['Glass compass','Coral seal','Ribbon wheel'] as const;
export const palettes = ['Sea glass','Sunrise','Orchid','Moon gold'];
export interface Garden { planted: number; tended: number; bonus: number }
export interface HarbourState {
  gardens: Partial<Record<TankId,Garden>>;
  stories: number[];
  observed: boolean;
  palette: number;
  cleans: number;
  active: number;
  displayed: number;
  legacy: { start: number | null; wins: number }[];
}

function integer(value: unknown, max = 1e9, fallback = 0) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? Math.min(value,max) : fallback;
}

export function sanitizeHarbour(raw: unknown, now = Date.now()): HarbourState {
  const r = (raw ?? {}) as Partial<HarbourState>;
  const gardens: HarbourState['gardens'] = {};
  for (const id of ['main','sanctuary','gallery'] as const) {
    const g = r.gardens?.[id];
    if (!g || !integer(g.planted,now)) continue;
    const planted = integer(g.planted,now);
    gardens[id] = { planted, tended: Math.max(planted,integer(g.tended,now)), bonus: integer(g.bonus,HOUR) };
  }
  const stories = tracks.map((_,i) => integer(r.stories?.[i],3));
  const legacy = tracks.map((_,i) => {
    const v = r.legacy?.[i];
    return { start: v?.start == null ? null : integer(v.start,1e9,-1), wins: integer(v?.wins) };
  });
  for (const item of legacy) if (item.start === -1) item.start = null;
  const active = integer(r.active,2,-1);
  const palette = integer(r.palette,3);
  const displayed = integer(r.displayed,2,-1);
  return { gardens, stories, legacy, observed: r.observed === true, cleans: integer(r.cleans),
    palette: stories[palette-1] === 3 ? palette : 0,
    displayed: legacy[displayed]?.wins ? displayed : -1, active: legacy[active]?.start != null ? active : -1 };
}

export function harbour(save: SaveState) {
  return save.harbour ??= sanitizeHarbour(null);
}

export function growth(garden: Garden, now: number) {
  return Math.min(1,(Math.max(0, now - garden.planted) + garden.bonus) / (4 * HOUR));
}

export function debris(garden: Garden, now: number) {
  return Math.max(0, Math.min(3,Math.floor((now - garden.tended) / (HOUR / 2))));
}

export function tend(save: SaveState, now = Date.now()) {
  const state = harbour(save);
  const id = save.activeTankId;
  const g = state.gardens[id];
  if (!g) {
    state.gardens[id] = { planted: now, tended: now, bonus: 0 };
    return true;
  }
  if (!debris(g,now)) return false;
  const fish = getTankWingSnapshot(save,id)?.fish ?? [];
  const fed = fish.filter(isWellFed);
  const cleaner = fed.some(f => getSpeciesTankRole(f.speciesId).id === 'cleaner') ||
    save.activeCompanions.includes('cleaner_shrimp');
  restoreWaterQuality(save,cleaner ? 10 : 5);
  g.tended = now;
  if (fed.length && save.waterQuality >= 80) g.bonus = Math.min(HOUR,g.bonus + HOUR / 4);
  state.cleans++;
  return true;
}

export const tales = [
  { name:'Mara · Naturalist', title:'The returning sea', steps:[
    ['Log the tide at the Harbour','The water leaves a silver line on the pier. Mara marks it in chalk before the next wave arrives.'],
    ['Discover a fish in Shallow Reef','A tangerine clown threads the pier posts. Its route follows the chalk line even after the rain.'],
    ['Plant a reef garden','Mara ties a cutting to the pier. Its first folded leaf points home, just like the little clown.']
  ]},
  { name:'Ivo · Hatchery keeper', title:'The nursery bell', steps:[
    ['Keep two fish in one wing','Ivo hangs a tiny brass bell above the nursery. Two quick notes mean feeding time.'],
    ['Hatch an egg in My Fish','An egg rocks before the bell rings. Ivo writes the names of both parents on its shell.'],
    ['Discover a Prism hybrid in the Hatchery','The empty shell splits sunlight into three colours. Ivo sets it in the nursery window.']
  ]},
  { name:'Nell · Curator', title:'A room for the deep', steps:[
    ['Donate a fish from My Fish','Nell records the donor beside the specimen. Every shelf in this room begins with a name.'],
    ['Reach 400 Museum fame','The first tide chart was stitched on sailcloth. Nell finds the same stitches on a torn fishing net.'],
    ['Land a Leviathan trophy','In the quiet gallery the trophy hums against its plinth. Far offshore, something answers.']
  ]}
] as const;

export function storyReady(save: SaveState, i: number) {
  const h = harbour(save);
  const checks = [
    [h.observed, Object.keys(save.discoveries).some(id => SPECIES_MAP[id]?.zone === 'shallow' && save.discoveries[id].count > 0), Object.keys(h.gardens).length > 0],
    [save.unlockedTanks.some(id => (getTankWingSnapshot(save,id)?.fish.length ?? 0) >= 2),save.stats.eggsHatched > 0,
      PRISM_PAIRS.some(([, , id]) => save.morphsDiscovered[id]?.length > 0)],
    [save.stats.fishDonated > 0,save.museumFame >= 400,Object.values(save.leviathansDefeated).some(n => n > 0)]
  ];
  return checks[i]?.[h.stories[i]] === true;
}

export function advanceStory(save: SaveState, i: number) {
  if (!storyReady(save,i)) return false;
  const h = harbour(save);
  if (++h.stories[i] === 3) h.palette = i + 1;
  return true;
}

export const targets = [5,3,2];
export const goals = ['Trigger 5 dive pools','Clean gardens 3 times','Win 2 races or one Cup'];
export function metric(save: SaveState, i: number) {
  return [save.stats.poolsTriggered, harbour(save).cleans,
    (save.competitions?.raceWins ?? 0) + 2 * (save.competitions?.cupWins ?? 0)][i];
}
export function legacyAction(save: SaveState, i: number, action:'start'|'claim'|'cancel') {
  const h = harbour(save);
  const item = h.legacy[i];
  if (save.anglerSkill < 525 || !item) return false;
  if (action === 'start') {
    item.start ??= metric(save,i);
    h.active = i;
    return true;
  }
  if (item.start === null || h.active !== i) return false;
  if (action === 'claim') {
    if (metric(save,i) - item.start < targets[i]) return false;
    item.wins++;
    h.displayed = i;
  }
  item.start = null;
  h.active = -1;
  return true;
}
