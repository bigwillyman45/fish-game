import { expect, it } from 'vitest';
import { getZoneSpecies, PRISM_PAIRS, SPECIES, SPECIES_MAP, getMaxLineDepth } from '../data/catalog';
import { eggParentNames, breedingOdds, hatchEgg, rollEgg, startBreeding } from '../data/hatchery';
import { getTrainSkillState, RARE_SPECIES } from '../data/fishing';
import { isStarPulse, leviathansByZone } from '../data/leviathans';
import { claimMuseumMilestone, purchaseDye } from '../gameLogic';
import { createFishInstance, migrateSave } from '../storage';
import { freshSave } from './helpers';

it('opens a 600m reef with six guide fish, a rare and a boss', () => {
  expect([0,1,2].map(round => isStarPulse('astral', round))).toEqual([false,true,false]);
  expect(isStarPulse('caldera', 1)).toBe(false);
  expect(getZoneSpecies('astral')).toHaveLength(6);
  expect(RARE_SPECIES.filter(sp => sp.zone === 'astral')).toHaveLength(1);
  expect(leviathansByZone('astral')[0].trophyId).toBe('orbit_crown');
  expect(getMaxLineDepth(12)).toBe(600);
  expect(getTrainSkillState({ level: 60, anglerSkill: 450, skillRank: 5, pearls: 6000 }).canTrain).toBe(true);
  const s = migrateSave({ ...freshSave(), skillRank: 6, anglerSkill: 525, unlockedZones: ['shallow','astral'] });
  expect(s.anglerSkill).toBe(525);
  expect(s.unlockedZones).toContain('astral');
});

for (const [left,right,id] of PRISM_PAIRS) {
  it('previews and hatches ' + id + ' with a persistent family record', () => {
    const s = freshSave();
    const now = Date.now();
    s.food = 2;
    s.tankFish = [left,right].map(species => ({ ...createFishInstance(species), xp: 100, hunger: 90 }));
    const [a,b] = s.tankFish;
    expect(startBreeding(s, now, Math.random, [a.uid,a.uid])).toBe(false);
    expect(s.food).toBe(2);
    expect(SPECIES_MAP[id].sellValue).toBe(Math.max(SPECIES_MAP[left].sellValue, SPECIES_MAP[right].sellValue));
    expect(SPECIES_MAP[id].pearlRate).toBe(Math.max(SPECIES_MAP[left].pearlRate, SPECIES_MAP[right].pearlRate));
    expect(breedingOdds(b,a).species[id]).toBe(20);
    expect(SPECIES.some(sp => sp.id === id)).toBe(false);
    const trials = Array.from({ length: 100 }, (_, i) => rollEgg(a,b,now,1,() => (i + 0.5) / 100));
    expect(trials.filter(egg => egg.babySpeciesId === id)).toHaveLength(20);
    expect(startBreeding(s, now, () => 0.5, [b.uid,a.uid])).toBe(true);
    const loaded = migrateSave(s, now);
    loaded.tankFish[0].nickname = 'Changed';
    const names = [SPECIES_MAP[right].name, SPECIES_MAP[left].name];
    expect(eggParentNames(loaded, loaded.breeding!)).toEqual(names);
    const baby = hatchEgg(loaded, loaded.breeding!.readyAt, createFishInstance)!;
    expect(baby.speciesId).toBe(id);
    expect(baby.parents).toEqual(names);
    expect(migrateSave(loaded).tankFish.find(f => f.uid === baby.uid)?.parents).toEqual(baby.parents);
  });
}

it('reserves curator rewards for milestone claims and pays out once', () => {
  const s = freshSave();
  expect(purchaseDye(s,'opal')).toBeNull();
  expect(claimMuseumMilestone(s,7)).toBeNull();
  s.museumFame = 10000;
  for (const index of [5,6,7]) {
    expect(claimMuseumMilestone(s,index)).toBeTruthy();
    expect(claimMuseumMilestone(s,index)).toBeNull();
  }
  const loaded = migrateSave(s);
  expect(loaded.ownedDyes).toEqual(expect.arrayContaining(['opal','eclipse']));
  expect(loaded.ownedDecor).toContain('curator_lantern');
});
