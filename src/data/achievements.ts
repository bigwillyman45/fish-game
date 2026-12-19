import { getMasteryStars, isWhopper, morphCount } from './hatchery';
import { SPECIES, ZONES, getZoneSpecies } from './catalog';
import { JUNK_ITEMS, MAX_ANGLER_SKILL } from './fishing';
import type { BobberId, SaveState, ZoneId } from '../types';

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  rewardText: string;
  pearls?: number;
  unlockBobber?: BobberId;
  /** If set, unlocking this achievement also grants an equippable title. */
  title?: string;
  check: (save: SaveState) => boolean;
}

const zoneComplete = (save: SaveState, zone: ZoneId): boolean => {
  const list = getZoneSpecies(zone);
  return list.length > 0 && list.every((s) => !!save.discoveries[s.id]);
};

const zoneAchievement = (
  zone: ZoneId,
  id: string,
  name: string,
  pearls: number
): AchievementDef => {
  const def = ZONES.find((z) => z.id === zone);
  const label = def ? def.name : zone;
  return {
    id,
    name,
    description: `Discover all ${getZoneSpecies(zone).length} species of ${label}.`,
    rewardText: `+${pearls} pearls, +5% tank pearls`,
    pearls,
    check: (save) => zoneComplete(save, zone)
  };
};

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_catch',
    name: 'First Catch',
    description: 'Land your first fish on a dive.',
    rewardText: '+15 pearls',
    pearls: 15,
    check: (save) => save.stats.fishLanded >= 1
  },
  {
    id: 'journeyman',
    name: 'Journeyman Angler',
    description: 'Train the Journeyman rank at the Dock Trainer (skill cap 150).',
    rewardText: '+30 pearls',
    pearls: 30,
    check: (save) => save.skillRank >= 1
  },
  {
    id: 'expert_angler',
    name: 'Expert Angler',
    description: 'Train the Expert rank at the Dock Trainer (skill cap 225).',
    rewardText: '+80 pearls',
    pearls: 80,
    check: (save) => save.skillRank >= 2
  },
  {
    id: 'artisan_angler',
    name: 'Artisan Angler',
    description: 'Train the Artisan rank at the Dock Trainer (skill cap 300).',
    rewardText: '+200 pearls',
    pearls: 200,
    check: (save) => save.skillRank >= 3
  },
  {
    id: 'master_rank',
    name: 'Grand Master Angler',
    description: 'Train the Master rank at the Dock Trainer (skill cap 375).',
    rewardText: '+350 pearls · Title: Grand Master Angler',
    pearls: 350,
    title: 'Grand Master Angler',
    check: (save) => save.skillRank >= 4
  },
  {
    id: 'old_salt',
    name: 'Old Salt',
    description: `Reach Angler Skill ${MAX_ANGLER_SKILL}.`,
    rewardText: '+300 pearls · Title: Old Salt',
    pearls: 300,
    title: 'Old Salt',
    check: (save) => save.anglerSkill >= MAX_ANGLER_SKILL
  },
  zoneAchievement('shallow', 'zone_shallow', 'Shallow Reef Scholar', 40),
  zoneAchievement('kelp', 'zone_kelp', 'Kelp Forest Scholar', 80),
  zoneAchievement('shipwreck', 'zone_shipwreck', 'Sunken Ship Scholar', 160),
  zoneAchievement('trench', 'zone_trench', 'Deep Trench Scholar', 320),
  zoneAchievement('cathedral', 'zone_cathedral', 'Coral Cathedral Scholar', 500),
  {
    id: 'mythic_hunter',
    name: 'Mythic Hunter',
    description: 'Land a Mythic fish.',
    rewardText: 'Unlocks Ironwood Bobber',
    unlockBobber: 'shield',
    check: (save) => save.stats.mythicsLanded >= 1
  },
  {
    id: 'pearl_diver',
    name: 'Pearl Diver',
    description: 'Collect 250 pearls on dives.',
    rewardText: 'Unlocks Pearl Magnet Bobber',
    unlockBobber: 'pearl',
    check: (save) => save.stats.divePearls >= 250
  },
  {
    id: 'junk_hoarder',
    name: 'Junk Hoarder',
    description: `Hook all ${JUNK_ITEMS.length} kinds of junk.`,
    rewardText: 'Unlocks Salvager Bobber · Title: Beachcomber',
    unlockBobber: 'salvager',
    title: 'Beachcomber',
    check: (save) => JUNK_ITEMS.every((j) => (save.junkCaught[j.id] ?? 0) > 0)
  },
  {
    id: 'named_rare_hunter',
    name: 'Legend of the Deep',
    description: 'Land any named rare.',
    rewardText: 'Unlocks Lantern Bobber · Title: Legend of the Deep',
    unlockBobber: 'lantern',
    title: 'Legend of the Deep',
    check: (save) => Object.keys(save.namedRares).length > 0
  },
  {
    id: 'one_that_got_away',
    name: 'The One That Got Away',
    description: 'Snap your line while a Mythic fish is on the hook.',
    rewardText: '+30 pearls · Title: The One That Got Away',
    pearls: 30,
    title: 'The One That Got Away',
    check: (save) => save.stats.snapsWithMythic >= 1
  },
  {
    id: 'derby_champion',
    name: 'Derby Champion',
    description: 'Score Gold in a weekly Pearl Derby.',
    rewardText: 'Unlocks Champion Bobber · Title: Derby Champion',
    unlockBobber: 'champion',
    title: 'Derby Champion',
    check: (save) => save.derby.rewardTier >= 3
  },
  {
    id: 'leviathan_slayer',
    name: 'Leviathan Slayer',
    description: 'Land any leviathan.',
    rewardText: '+200 pearls · Title: Leviathan Slayer',
    pearls: 200,
    title: 'Leviathan Slayer',
    check: (save) => Object.values(save.leviathansDefeated ?? {}).some((n) => n > 0)
  },
  {
    id: 'endless_diver',
    name: 'Endless Diver',
    description: 'Score 300 or more in an Endless Deep Dive.',
    rewardText: '+100 pearls',
    pearls: 100,
    check: (save) => (save.endlessBest ?? 0) >= 300
  },
  {
    id: 'master_angler',
    name: 'Master Angler',
    description: `Discover all ${SPECIES.length} species in the Field Guide.`,
    rewardText: '+500 pearls · Title: Master Angler',
    pearls: 500,
    title: 'Master Angler',
    check: (save) => SPECIES.every((s) => !!save.discoveries[s.id])
  },
  {
    id: 'first_hatch', name: 'First Hatch', description: 'Hatch an egg.',
    pearls: 50, rewardText: '+50 pearls', check: save => save.stats.eggsHatched >= 1
  },
  {
    id: 'morph_collector', name: 'Morph Collector', description: 'Discover 12 species and morph combinations.',
    pearls: 150, rewardText: '+150 pearls · Title: Morph Artist', title: 'Morph Artist',
    check: save => morphCount(save) >= 12
  },
  {
    id: 'whopper_hunter', name: 'Whopper Hunter', description: 'Land Whoppers of five species.',
    pearls: 100, rewardText: '+100 pearls',
    check: save => Object.keys(save.discoveries).filter(id => isWhopper(save.discoveries, id)).length >= 5
  },
  {
    id: 'museum_curator', name: 'Harbor Curator', description: 'Earn 1800 Harbor Museum fame.',
    pearls: 150, rewardText: '+150 pearls · Title: Harbor Curator', title: 'Harbor Curator',
    check: save => (save.museumFame ?? 0) >= 1800
  },
  {
    id: 'festival_friend', name: 'Festival Friend', description: 'Land 3 Tide Festival species.',
    pearls: 80, rewardText: '+80 pearls', check: save => (save.stats.festivalCatches ?? 0) >= 3
  },
  {
    id: 'night_owl', name: 'Night Owl', description: 'Finish a dive under the Full Moon.',
    pearls: 60, rewardText: '+60 pearls', check: save => (save.stats.fullMoonDives ?? 0) >= 1
  },
  {
    id: 'grandmaster_rank',
    name: 'Tide Sovereign',
    description: 'Train the Grandmaster rank at the Dock Trainer (skill cap 450).',
    rewardText: '+500 pearls · Title: Tide Sovereign',
    pearls: 500,
    title: 'Tide Sovereign',
    check: (save) => save.skillRank >= 5
  },
  zoneAchievement('caldera', 'zone_caldera', 'Thermal Caldera Scholar', 750),
  {
    id: 'caldera_slayer',
    name: 'Caldera Sovereign',
    description: 'Land The Magma Sovereign in Thermal Caldera.',
    rewardText: '+300 pearls · Unlocks Obsidian Bobber · Title: Caldera Sovereign',
    pearls: 300,
    unlockBobber: 'magma',
    title: 'Caldera Sovereign',
    check: (save) => (save.leviathansDefeated?.leviathan_caldera ?? 0) > 0
  },
  {
    id: 'harbor_contractor',
    name: 'Harbor Contractor',
    description: 'Complete 10 Harbor Orders.',
    rewardText: '+150 pearls · Unlocks Harbor Bell Bobber · Title: Harbor Hand',
    pearls: 150,
    unlockBobber: 'harbor',
    title: 'Harbor Hand',
    check: (save) => (save.stats.ordersCompleted ?? 0) >= 10
  },
  {
    id: 'fashion_icon',
    name: 'Fashion Icon',
    description: 'Unlock 4 colour sets and 4 accessories.',
    rewardText: '+120 pearls · Title: Reef Stylist',
    pearls: 120,
    title: 'Reef Stylist',
    check: (save) =>
      (save.ownedDyes ?? []).filter((d) => d !== 'natural').length >= 4 &&
      (save.ownedAccessories ?? []).filter((a) => a !== 'none').length >= 4
  },
  {
    id: 'species_master',
    name: 'Species Master',
    description: 'Reach 3-star mastery on 5 Field Guide species.',
    rewardText: '+200 pearls · Title: Ocean Scholar',
    pearls: 200,
    title: 'Ocean Scholar',
    check: (save) =>
      SPECIES.filter((s) => getMasteryStars(save.discoveries[s.id]?.count ?? 0) >= 3).length >= 5
  }
];

export const ACHIEVEMENT_MAP: Record<string, AchievementDef> = Object.fromEntries(
  ACHIEVEMENTS.map((a) => [a.id, a])
);

export interface TitleDef {
  id: string;
  title: string;
  achievementName: string;
}

export const TITLES: TitleDef[] = ACHIEVEMENTS.filter((a) => !!a.title).map((a) => ({
  id: a.id,
  title: a.title as string,
  achievementName: a.name
}));

export const TITLE_MAP: Record<string, TitleDef> = Object.fromEntries(TITLES.map((t) => [t.id, t]));

/** Display name for an equipped title id, or null if none/invalid. */
export function getEquippedTitleName(equippedTitle: string | null | undefined): string | null {
  if (!equippedTitle) return null;
  return TITLE_MAP[equippedTitle]?.title ?? null;
}

/** True if the equipped title is actually earned (unlocked achievement that grants it). */
export function isTitleUnlocked(save: Pick<SaveState, 'achievements'>, titleId: string): boolean {
  return !!TITLE_MAP[titleId] && !!save.achievements[titleId];
}

export function getZoneBonusPct(discoveries: SaveState['discoveries'], zone: ZoneId): number {
  const list = getZoneSpecies(zone);
  return list.length > 0 && list.every((s) => !!discoveries[s.id]) ? 5 : 0;
}
