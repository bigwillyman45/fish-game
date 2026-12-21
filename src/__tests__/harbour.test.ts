import { describe, expect, it } from 'vitest';
import '../data/catalog';
import { finishCupCast, ensureCompetitions } from '../competitions';
import { startCupBracket } from '../cup';
import { enterDerbyState } from '../gameLogic';
import { makeResult } from './helpers';
import { createDefaultSave, migrateSave } from '../storage';
import { advanceStory, debris, growth, harbour, HOUR, legacyAction, sanitizeHarbour, tend } from '../data/harbour';
import type { SaveState } from '../types';

function profile() {
  return {
    activeTankId: 'main', unlockedTanks: ['main','gallery'], tankWings: {},
    tankFish: [{speciesId:'tangerine_clown', hunger:90}], activeDecor:[], activeCompanions:[],
    waterQuality: 85, stats: {poolsTriggered:10,eggsHatched:1,fishDonated:1},
    anglerSkill:525, discoveries:{tangerine_clown:{count:1}}, museumFame:450,
    morphsDiscovered:{}, leviathansDefeated:{leviathan_trench:1}, competitions:{raceWins:3,cupWins:1}
  } as unknown as SaveState;
}

describe('Reef gardens', () => {
  it('limits growth and debris across inactive wings, long absences and clock rollback', () => {
    const s = profile();
    tend(s,HOUR);
    s.activeTankId='gallery';
    tend(s,2*HOUR);
    const {main,gallery} = harbour(s).gardens;
    expect(growth(main!,3*HOUR)).toBe(0.5);
    expect(growth(gallery!,3*HOUR)).toBe(0.25);
    expect(growth(main!,1)).toBe(0);
    expect(growth(main!,1e12)).toBe(1);
    expect(debris(main!,1e12)).toBe(3);
    expect(tend(s,1)).toBe(false);
  });
  it('limits sweep rewards, uses cleaner companions and caps growth bonuses', () => {
    const s = profile();
    s.activeCompanions=['cleaner_shrimp'];
    tend(s,HOUR);
    expect(tend(s,1.5*HOUR)).toBe(true);
    expect(s.waterQuality).toBe(95);
    expect(tend(s,1.5*HOUR)).toBe(false);
    expect(harbour(s).cleans).toBe(1);
    for(let i=2;i<10;i++) tend(s,i*HOUR);
    expect(harbour(s).gardens.main?.bonus).toBe(HOUR);
  });
});

it('preserves earlier discoveries, advances pages once and awards a permanent colour', () => {
  const s = profile();
  expect(advanceStory(s,0)).toBe(false);
  harbour(s).observed=true;
  expect(advanceStory(s,0)).toBe(true);
  expect(advanceStory(s,0)).toBe(true);
  expect(advanceStory(s,0)).toBe(false);
  tend(s,HOUR);
  expect(advanceStory(s,0)).toBe(true);
  expect(advanceStory(s,0)).toBe(false);
  expect(sanitizeHarbour(JSON.parse(JSON.stringify(s.harbour))).palette).toBe(1);
  for (let i=0;i<3;i++) expect(advanceStory(s,2)).toBe(true);
  expect(harbour(s).palette).toBe(3);
});

it('sanitizes malformed legacy and garden state without unlocking cosmetics', () => {
  const h = sanitizeHarbour({palette:2, gardens:{main:{planted:-5}},legacy:[{wins:-1}],displayed:0});
  expect(h.palette).toBe(0);
  expect(h.gardens).toEqual({});
  expect(h.displayed).toBe(-1);
  expect(h.legacy[0].wins).toBe(0);
  expect(sanitizeHarbour(undefined).stories).toEqual([0,0,0]);
});

it('isolates optional legacy counters and prevents repeated claims', () => {
  const s = profile();
  const fish = s.tankFish;
  s.anglerSkill=450;
  expect(legacyAction(s,0,'start')).toBe(false);
  s.anglerSkill=525;
  expect(legacyAction(s,0,'start')).toBe(true);
  expect(legacyAction(s,0,'claim')).toBe(false);
  s.stats.poolsTriggered+=5;
  legacyAction(s,1,'start');
  expect(legacyAction(s,1,'cancel')).toBe(true);
  legacyAction(s,0,'start');
  expect(legacyAction(s,0,'claim')).toBe(true);
  expect(legacyAction(s,0,'claim')).toBe(false);
  expect(harbour(s).legacy[0].wins).toBe(1);
  legacyAction(s,2,'start');
  s.competitions!.cupWins++;
  expect(legacyAction(s,2,'claim')).toBe(true);
  expect(s.tankFish).toBe(fish);
  expect(s.anglerSkill).toBe(525);
});

it('migrates older profiles and restores a garden, progress and story rewards', () => {
  const now = 10 * HOUR;
  const s = migrateSave(createDefaultSave(), now);
  expect(s.harbour?.gardens).toEqual({});
  tend(s,now);
  s.anglerSkill = 525;
  legacyAction(s,0,'start');
  harbour(s).stories[0] = 3;
  harbour(s).palette = 1;
  const restored = migrateSave(JSON.parse(JSON.stringify(s)),now+HOUR);
  expect(restored.harbour).toEqual(s.harbour);
  expect(restored.tankFish.map(f=>f.uid)).toEqual(s.tankFish.map(f=>f.uid));
});

it('keeps growth natural when fish are hungry and the water is cloudy', () => {
  const s = profile();
  s.tankFish[0].hunger = 5;
  s.waterQuality = 41;
  tend(s,HOUR);
  tend(s,HOUR*2);
  expect(s.waterQuality).toBe(46);
  expect(harbour(s).gardens.main?.bonus).toBe(0);
});

it('restores an active Cup round without spending Derby or Endless casts', () => {
  const s = createDefaultSave();
  const now = Date.now();
  const state = ensureCompetitions(s);
  state.raceWins = 3;
  startCupBracket(state.cup, now, { seed: 731 });
  expect(enterDerbyState(s)).toBe(false);
  finishCupCast(s, makeResult({ endless: true }), now);
  expect(state.cup.bracket?.matches[0].playerCasts).toHaveLength(0);
  finishCupCast(s, makeResult({ snapped: true }), now + 100);
  const loaded = migrateSave(JSON.parse(JSON.stringify(s)), now + 200);
  expect(loaded.competitions?.raceWins).toBe(3);
  expect(loaded.competitions?.cup.bracket?.matches[0].playerCasts).toHaveLength(1);
  expect(loaded.derby.castsUsed).toBe(0);
  loaded.derby.active = true;
  finishCupCast(loaded, makeResult(), now + 300);
  expect(loaded.competitions?.cup.bracket?.matches[0].playerCasts).toHaveLength(1);
  loaded.derby.active = false;
  loaded.competitions!.cup.weekKey = '2000-01-03';
  expect(enterDerbyState(loaded)).toBe(true);
});
