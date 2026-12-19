import { describe, expect, it } from 'vitest';
import { SPECIES, UPGRADES, getHookCapacity } from '../data/catalog';
import {
  ACCESSORY_LIST,
  DYE_LIST,
  getAccessoryDef,
  getAppearanceSpecies,
  getDyeDef,
  getDyedSpecies,
  transformHex
} from '../data/customization';
import {
  applyFishAccessory,
  applyFishDye,
  findFishByUid,
  purchaseAccessory,
  purchaseDye
} from '../gameLogic';
import { createDefaultSave } from '../storage';
import type { AccessoryId, DyeId } from '../data/customization';

const IDENTITY = { hueShift: 0, satMult: 1, lightMult: 1 };

describe('hook capacity (Drop 0)', () => {
  it('starts at 2 and reaches 8 at hook level 6', () => {
    expect(getHookCapacity(0)).toBe(2);
    expect(getHookCapacity(1)).toBe(3);
    expect(getHookCapacity(6)).toBe(8);
    const hook = UPGRADES.find((u) => u.id === 'hook')!;
    expect(hook.maxLevel).toBe(6);
    expect(hook.valueLabel(0)).toBe('2 fish/cast');
    expect(hook.description).toContain('2 fish per cast');
  });
});

describe('transformHex', () => {
  it('is the identity for a neutral transform', () => {
    expect(transformHex('#3a7bd5', IDENTITY)).toBe('#3a7bd5');
    expect(transformHex('#fff', IDENTITY)).toBe('#ffffff');
  });

  it('shifts hue and wraps at 360', () => {
    expect(transformHex('#ff0000', { ...IDENTITY, hueShift: 120 })).toBe('#00ff00');
    expect(transformHex('#ff0000', { ...IDENTITY, hueShift: -120 })).toBe('#0000ff');
    expect(transformHex('#ff0000', { ...IDENTITY, hueShift: 480 })).toBe('#00ff00');
  });

  it('clamps saturation and lightness to 0..1', () => {
    expect(transformHex('#ff0000', { ...IDENTITY, satMult: 0 })).toBe('#808080');
    expect(transformHex('#ff0000', { ...IDENTITY, lightMult: 5 })).toBe('#ffffff');
    expect(transformHex('#336699', { ...IDENTITY, lightMult: 0 })).toBe('#000000');
  });

  it('returns unparseable colours untouched', () => {
    expect(transformHex('not-a-colour', { ...IDENTITY, hueShift: 90 })).toBe('not-a-colour');
  });
});

describe('getDyedSpecies', () => {
  const sp = SPECIES[0];

  it('returns the same species for natural, missing or unknown dyes', () => {
    expect(getDyedSpecies(sp)).toBe(sp);
    expect(getDyedSpecies(sp, 'natural')).toBe(sp);
    expect(getDyedSpecies(sp, 'bogus')).toBe(sp);
    expect(getAppearanceSpecies(sp, {})).toBe(sp);
  });

  it('recolours body parts, keeps the eye and memoises', () => {
    const dyed = getDyedSpecies(sp, 'midnight');
    expect(dyed).not.toBe(sp);
    expect(dyed.id).toBe(sp.id);
    expect(dyed.bodyColor).not.toBe(sp.bodyColor);
    expect(dyed.bellyColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(dyed.eyeColor).toBe(sp.eyeColor);
    expect(getDyedSpecies(sp, 'midnight')).toBe(dyed);
    expect(getAppearanceSpecies(sp, { dyeId: 'midnight' })).toBe(dyed);
  });

  it('transforms glowColor only when present', () => {
    const glow = SPECIES.find((s) => s.glowColor);
    if (glow) expect(getDyedSpecies(glow, 'orchid').glowColor).not.toBe(glow.glowColor);
    const plain = SPECIES.find((s) => !s.glowColor)!;
    expect(getDyedSpecies(plain, 'orchid').glowColor).toBeUndefined();
  });
});

describe('definitions', () => {
  it('have unique ids, natural/none are free and first', () => {
    expect(new Set(DYE_LIST.map((d) => d.id)).size).toBe(DYE_LIST.length);
    expect(new Set(ACCESSORY_LIST.map((a) => a.id)).size).toBe(ACCESSORY_LIST.length);
    expect(DYE_LIST[0]).toMatchObject({ id: 'natural', cost: 0 });
    expect(ACCESSORY_LIST[0]).toMatchObject({ id: 'none', cost: 0 });
    expect(DYE_LIST).toHaveLength(10);
    expect(ACCESSORY_LIST).toHaveLength(10);
    for (const a of ACCESSORY_LIST) {
      expect(a.icon).toBeTruthy();
      expect(a.description).toBeTruthy();
    }
  });

  it('fall back safely for unknown ids', () => {
    expect(getDyeDef('nope').id).toBe('natural');
    expect(getDyeDef(undefined).id).toBe('natural');
    expect(getAccessoryDef('nope').id).toBe('none');
    expect(getAccessoryDef(null).id).toBe('none');
    expect(getDyeDef('gilded').cost).toBe(70);
    expect(getAccessoryDef('coral_crown').cost).toBe(90);
  });

  it('default save owns only natural and none', () => {
    const s = createDefaultSave();
    expect(s.ownedDyes).toEqual(['natural']);
    expect(s.ownedAccessories).toEqual(['none']);
  });
});

describe('customization game logic', () => {
  it('purchases deduct pearls, require funds and equip on the given fish', () => {
    const s = createDefaultSave();
    const fish = s.tankFish[0];
    expect(purchaseDye(s, 'sunset', fish)).toBeNull(); // 10 pearls < 25
    s.pearls = 100;
    expect(purchaseDye(s, 'sunset', fish)).toBe('Sunset');
    expect(s.pearls).toBe(75);
    expect(s.ownedDyes).toEqual(['natural', 'sunset']);
    expect(fish.dyeId).toBe('sunset');
    expect(purchaseDye(s, 'sunset', fish)).toBeNull(); // already owned
    expect(purchaseDye(s, 'bogus' as DyeId, fish)).toBeNull();
    expect(purchaseAccessory(s, 'bandana', null)).toBe('Bandana');
    expect(s.pearls).toBe(50);
    expect(fish.accessoryId).toBeUndefined();
    expect(purchaseAccessory(s, 'coral_crown', fish)).toBeNull(); // 90 > 50
  });

  it('applying requires ownership and natural/none remove the field', () => {
    const s = createDefaultSave();
    const fish = s.tankFish[0];
    expect(applyFishDye(s, fish.uid, 'gilded')).toBe(false);
    expect(applyFishAccessory(s, fish.uid, 'snorkel')).toBe(false);
    s.ownedDyes.push('gilded');
    s.ownedAccessories.push('snorkel');
    expect(applyFishDye(s, fish.uid, 'gilded')).toBe(true);
    expect(applyFishAccessory(s, fish.uid, 'snorkel')).toBe(true);
    expect(fish).toMatchObject({ dyeId: 'gilded', accessoryId: 'snorkel' });
    expect(applyFishDye(s, fish.uid, 'natural')).toBe(true);
    expect(applyFishAccessory(s, fish.uid, 'none' as AccessoryId)).toBe(true);
    expect('dyeId' in fish).toBe(false);
    expect('accessoryId' in fish).toBe(false);
    expect(applyFishDye(s, 'missing', 'natural')).toBe(false);
  });

  it('finds fish in the tank or in storage', () => {
    const s = createDefaultSave();
    const stored = { ...s.tankFish[0], uid: 'stored_1' };
    s.storedFish.push(stored);
    expect(findFishByUid(s, 'stored_1')).toBe(stored);
    expect(findFishByUid(s, s.tankFish[0].uid)).toBe(s.tankFish[0]);
    expect(findFishByUid(s, 'nope')).toBeUndefined();
  });
});
