import { morphDef } from './hatchery';
import type { FishSpecies } from '../types';

export type DyeId = 'natural' | 'sunset' | 'seafoam' | 'orchid' | 'gilded' | 'frost' | 'midnight' | 'ember' | 'abyssal' | 'sakura' | 'opal' | 'eclipse';
export type AccessoryId =
  | 'none'
  | 'pearl_chain'
  | 'bandana'
  | 'snorkel'
  | 'hibiscus'
  | 'captain_hat'
  | 'coral_crown'
  | 'sunglasses'
  | 'top_hat'
  | 'halo';

export interface ColorTransform {
  hueShift: number; // degrees
  satMult: number;
  lightMult: number;
}

export interface DyeDef extends ColorTransform {
  id: DyeId;
  museumOnly?: boolean;
  name: string;
  cost: number;
}

export interface AccessoryDef {
  id: AccessoryId;
  name: string;
  icon: string;
  description: string;
  cost: number;
}

export interface FishAppearance {
  morphId?: string;
  dyeId?: DyeId;
}

export const DYE_LIST: DyeDef[] = [
  { id: 'natural', name: 'Natural', cost: 0, hueShift: 0, satMult: 1, lightMult: 1 },
  { id: 'sunset', name: 'Sunset', cost: 25, hueShift: 35, satMult: 1.15, lightMult: 1.04 },
  { id: 'seafoam', name: 'Seafoam', cost: 25, hueShift: -48, satMult: 1.1, lightMult: 1.06 },
  { id: 'orchid', name: 'Orchid', cost: 40, hueShift: 85, satMult: 1.08, lightMult: 1.02 },
  { id: 'gilded', name: 'Gilded', cost: 70, hueShift: 18, satMult: 1.4, lightMult: 1.12 },
  { id: 'frost', name: 'Frost', cost: 45, hueShift: -12, satMult: 0.55, lightMult: 1.18 },
  { id: 'midnight', name: 'Midnight', cost: 60, hueShift: 160, satMult: 1.1, lightMult: 0.72 },
  { id: 'ember', name: 'Ember', cost: 55, hueShift: -22, satMult: 1.38, lightMult: 0.98 },
  { id: 'abyssal', name: 'Abyssal', cost: 65, hueShift: 215, satMult: 1.25, lightMult: 0.68 },
  { id: 'opal', name: 'Curator Opal', museumOnly: true, cost: 0, hueShift: 98, satMult: 0.66, lightMult: 1.26 },
  { id: 'eclipse', name: 'Curator Eclipse', museumOnly: true, cost: 0, hueShift: 266, satMult: 1.55, lightMult: 0.62 },
  { id: 'sakura', name: 'Sakura', cost: 50, hueShift: 315, satMult: 0.85, lightMult: 1.16 }
];

export const ACCESSORY_LIST: AccessoryDef[] = [
  { id: 'none', name: 'None', icon: '∅', description: 'Plain and natural.', cost: 0 },
  { id: 'pearl_chain', name: 'Pearl Necklace', icon: '📿', description: 'A glossy string of tiny pearls.', cost: 30 },
  { id: 'bandana', name: 'Bandana', icon: '🧣', description: 'A dotted red headband with a jaunty knot.', cost: 25 },
  { id: 'snorkel', name: 'Snorkel Mask', icon: '🤿', description: 'Ready for the shallows.', cost: 35 },
  { id: 'hibiscus', name: 'Hibiscus Clip', icon: '🌺', description: 'A pink island blossom.', cost: 30 },
  { id: 'captain_hat', name: "Captain's Hat", icon: '⚓', description: 'Command the tank in navy and gold.', cost: 60 },
  { id: 'coral_crown', name: 'Coral Crown', icon: '👑', description: 'A golden crown with a coral gem.', cost: 90 },
  { id: 'sunglasses', name: 'Reef Shades', icon: '🕶️', description: 'Cool dark lenses for bright shoals.', cost: 45 },
  { id: 'top_hat', name: 'Dapper Top Hat', icon: '🎩', description: 'Charcoal silk with a crimson band.', cost: 75 },
  { id: 'halo', name: 'Abyssal Halo', icon: '😇', description: 'A glowing golden ring floating above.', cost: 110 }
];

export const DYE_MAP: Record<string, DyeDef> = Object.fromEntries(DYE_LIST.map((d) => [d.id, d]));
export const ACCESSORY_MAP: Record<string, AccessoryDef> = Object.fromEntries(
  ACCESSORY_LIST.map((a) => [a.id, a])
);

export function isDyeId(id: unknown): id is DyeId {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(DYE_MAP, id);
}

export function isAccessoryId(id: unknown): id is AccessoryId {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(ACCESSORY_MAP, id);
}

export function getDyeDef(id: string | undefined | null): DyeDef {
  return isDyeId(id) ? DYE_MAP[id] : DYE_MAP.natural;
}

export function getAccessoryDef(id: string | undefined | null): AccessoryDef {
  return isAccessoryId(id) ? ACCESSORY_MAP[id] : ACCESSORY_MAP.none;
}

function hexToRgb(hex: string): [number, number, number] | null {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hp < 1) [r1, g1, b1] = [c, x, 0];
  else if (hp < 2) [r1, g1, b1] = [x, c, 0];
  else if (hp < 3) [r1, g1, b1] = [0, c, x];
  else if (hp < 4) [r1, g1, b1] = [0, x, c];
  else if (hp < 5) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const m = l - c / 2;
  return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)];
}

function toHex(rgb: [number, number, number]): string {
  return '#' + rgb.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
}

/** hex -> HSL -> shift hue (wraps 360), scale sat/light (clamped 0..1) -> hex. Unparseable input is returned as-is. */
export function transformHex(hex: string, t: ColorTransform): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  const nh = (((h + t.hueShift) % 360) + 360) % 360;
  const ns = Math.max(0, Math.min(1, s * t.satMult));
  const nl = Math.max(0, Math.min(1, l * t.lightMult));
  return toHex(hslToRgb(nh, ns, nl));
}

const dyedCache = new Map<string, FishSpecies>();

function recolor(species: FishSpecies, t: ColorTransform): FishSpecies {
  const out: FishSpecies = {
    ...species,
    bodyColor: transformHex(species.bodyColor, t),
    bellyColor: transformHex(species.bellyColor, t),
    finColor: transformHex(species.finColor, t),
    patternColor: transformHex(species.patternColor, t)
  };
  if (species.glowColor) out.glowColor = transformHex(species.glowColor, t);
  return out;
}

export function getDyedSpecies(species: FishSpecies, dyeId?: string | null, morphId?: string): FishSpecies {
  const morph = morphDef(morphId);
  const dye = getDyeDef(dyeId);
  if (morph.id === 'normal' && dye.id === 'natural') return species;
  const key = `${species.id}|${morph.id}|${dye.id}`;
  const hit = dyedCache.get(key);
  if (hit) return hit;
  const base = morph.id === 'normal' ? species : recolor(species, morph);
  const result = dye.id === 'natural' ? base : recolor(base, dye);
  dyedCache.set(key, result);
  return result;
}

export function getAppearanceSpecies(species: FishSpecies, appearance: FishAppearance): FishSpecies {
  return getDyedSpecies(species, appearance.dyeId, appearance.morphId);
}
