import { describe, expect, it } from 'vitest';
import { SPECIES } from '../data/catalog';
import { DYE_MAP, getAppearanceSpecies, transformHex } from '../data/customization';
import { RARE_SPECIES } from '../data/fishing';
import {
  BREED_COOLDOWN_MS, BREED_DURATION_MS, breedingDuration, claimVisitor, createVisitorState,
  eligibleParents, getMasteryStars, getMorphPearlMultiplier, getWhopperPearlMultiplier,
  hatchEgg, isVisitorRequestMet, isWhopper, morphDef, rollEgg, startBreeding
} from '../data/hatchery';
import { calculateTankPearlRate, createFishInstance } from '../storage';
import { freshSave } from './helpers';

const now = BREED_COOLDOWN_MS * 2;
function pair() {
  const s = freshSave();
  s.food = 2;
  s.tankFish = SPECIES.slice(0, 2).map(sp => ({ ...createFishInstance(sp.id, 1), xp: 72, hunger: 60 }));
  return s;
}

describe('breeding', () => {
  it('checks bond, hunger, cooldown, food and room before spending', () => {
    const s = pair();
    const [a,b] = s.tankFish;
    a.xp--;
    b.hunger--;
    expect(eligibleParents(s, now)).toHaveLength(0);
    a.xp++;
    b.hunger++;
    b.lastBredAt = now - BREED_COOLDOWN_MS + 1;
    expect(startBreeding(s, now)).toBe(false);
    s.food = 1;
    expect(startBreeding(s, now + 1)).toBe(false);
    s.food = 2;
    s.tankFish.push(createFishInstance(a.speciesId));
    expect(startBreeding(s, now + 1)).toBe(false);
    expect(s.food).toBe(2);
  });

  it('keeps rolled data after a sale and waits for tank space', () => {
    const s = pair();
    expect(breedingDuration(s)).toBe(BREED_DURATION_MS);
    s.activeDecor.push('seahorse_carousel');
    expect(startBreeding(s, now, () => .99)).toBe(true);
    expect(s.food).toBe(0);
    expect(s.tankFish.map(f => f.lastBredAt)).toEqual([now, now]);
    expect(eligibleParents(s, now + BREED_COOLDOWN_MS)).toHaveLength(0);
    const egg = s.breeding!;
    expect(egg.readyAt).toBe(now + 135000);
    expect(hatchEgg(s, egg.readyAt - 1, createFishInstance)).toBeNull();
    s.tankFish.push(createFishInstance(egg.babySpeciesId));
    expect(hatchEgg(s, egg.readyAt, createFishInstance)).toBeNull();
    s.tankFish.splice(0, 2);
    expect(hatchEgg(s, egg.readyAt, createFishInstance)).toMatchObject({
      speciesId: egg.babySpeciesId, morph: 'prismatic', hunger: 80, xp: 0, sizeFactor: 1.12
    });
    expect(s.morphsDiscovered[egg.babySpeciesId]).toContain('prismatic');
    expect(s.stats.eggsHatched).toBe(1);
    expect(s.breeding).toBeNull();
  });

  it('adds four weight per parent, picks either species and clamps sizes', () => {
    const [a,b] = pair().tankFish;
    a.sizeFactor = b.sizeFactor = .75;
    expect(rollEgg(a,b,now,1,() => 0)).toMatchObject({ babySize: .75, babySpeciesId: a.speciesId });
    expect(rollEgg(a,b,now,1,() => .94).babyMorph).toBe('golden');
    a.morph = b.morph = 'prismatic';
    expect(rollEgg(a,b,now,1,() => .94)).toMatchObject({ babyMorph: 'prismatic', babySpeciesId: b.speciesId });
    a.sizeFactor = b.sizeFactor = 1.3;
    expect(rollEgg(a,b,now,1,() => .99).babySize).toBe(1.3);
  });
});

it('layers morph before dye and keeps the wild palette separate', () => {
  const sp = SPECIES[0];
  const color = transformHex(transformHex(sp.bodyColor, morphDef('neon')), DYE_MAP.sunset);
  expect(getAppearanceSpecies(sp, { dyeId: 'sunset', morphId: 'neon' }).bodyColor).toBe(color);
  expect(getAppearanceSpecies(sp, { dyeId: 'sunset' }).bodyColor).toBe(transformHex(sp.bodyColor, DYE_MAP.sunset));
});

it('stacks personal morph and species record bonuses', () => {
  const s = freshSave();
  const fish = s.tankFish[0];
  const id = fish.speciesId;
  const base = calculateTankPearlRate(s);
  expect(isWhopper(s.discoveries, id)).toBe(false);
  s.discoveries[id].bestSize = 1.15;
  expect(getWhopperPearlMultiplier(s.discoveries, id)).toBe(1.02);
  fish.morph = 'golden';
  expect(getMorphPearlMultiplier(fish)).toBe(1.05);
  fish.morph = 'prismatic';
  expect(Math.abs(calculateTankPearlRate(s) - base * 1.1 * 1.02)).toBeLessThan(.12);
  expect([0,1,4,5,14,15].map(getMasteryStars)).toEqual([0,1,1,2,2,3]);
});

it('generates stable requests and pays each visitor once for a matching swimmer', () => {
  const seen = new Set<string>();
  for (let day = 10; day <= 19; day++) {
    const s = freshSave();
    const date = '2026-01-' + day;
    const v = s.visitor = createVisitorState(date);
    expect(v).toEqual(createVisitorState(date));
    seen.add(v.requestTarget ?? v.requestKind);
    const fish = createFishInstance(RARE_SPECIES[0].id, 1.15);
    fish.morph = v.requestTarget;
    fish.xp = 144;
    s.storedFish.push(fish);
    expect(isVisitorRequestMet(s)).toBe(false);
    s.tankFish.push(s.storedFish.pop()!);
    const before = s.pearls;
    const total = s.totalPearlsEarned;
    expect(claimVisitor(s)).toBe(true);
    expect(claimVisitor(s)).toBe(false);
    expect(s.postcards[v.visitorId]).toBe(1);
    expect(s.stats.visitorTips).toBe(1);
    expect(s.pearls).toBe(before + v.rewardPearls);
    expect(s.totalPearlsEarned).toBe(total + v.rewardPearls);
  }
  expect(seen.size).toBe(8);
});
