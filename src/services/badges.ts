import type { FamilyMember, FamilyState, ChoreSubmission } from '../types.ts';

export type BadgeTier = 'bronze' | 'argent' | 'or' | 'diamant';

export interface BadgeItem {
  id: string;
  title: string;
  description: string;
  icon: string;
  tier: BadgeTier;
  category: string;
}

export interface MemberBadgeProgress {
  badge: BadgeItem;
  unlocked: boolean;
  progress: number;
  max: number;
  percentage: number;
}

export const ALL_BADGES: BadgeItem[] = [
  {
    id: 'premiere_corvee',
    title: 'Première Victoire',
    description: 'Accomplir et faire valider sa 1ère mission',
    icon: '🌱',
    tier: 'bronze',
    category: 'Général',
  },
  {
    id: 'apprenti_5',
    title: 'Apprenti Courageux',
    description: 'Valider 5 missions au total',
    icon: '🧹',
    tier: 'bronze',
    category: 'Général',
  },
  {
    id: 'dix_corvees',
    title: '10 Missions Terminées',
    description: 'Atteindre le cap de 10 missions accomplies et validées',
    icon: '⭐',
    tier: 'argent',
    category: 'Général',
  },
  {
    id: 'maitre_du_rangement',
    title: 'Maître du Rangement',
    description: 'Réaliser 5 missions de chambre ou de ménage',
    icon: '🛏️',
    tier: 'or',
    category: 'Rangement',
  },
  {
    id: 'as_cuisine',
    title: 'As de la Cuisine',
    description: 'Réaliser 5 missions en cuisine (table, vaisselle...)',
    icon: '🍽️',
    tier: 'argent',
    category: 'Cuisine',
  },
  {
    id: 'ami_animaux',
    title: 'Ami des Animaux',
    description: 'Prendre soin des animaux 3 fois',
    icon: '🐱',
    tier: 'argent',
    category: 'Animaux',
  },
  {
    id: 'as_devoirs',
    title: 'Champion des Devoirs',
    description: 'Faire ses devoirs sans râler 3 fois',
    icon: '📚',
    tier: 'argent',
    category: 'École',
  },
  {
    id: 'touche_a_tout',
    title: 'Touche-à-Tout',
    description: 'Réaliser des missions dans au moins 3 catégories différentes',
    icon: '🌈',
    tier: 'or',
    category: 'Polyvalence',
  },
  {
    id: 'club_100',
    title: 'Centurion (100 Pts)',
    description: 'Cumuler 100 points au total',
    icon: '💯',
    tier: 'argent',
    category: 'Score',
  },
  {
    id: 'heros_300',
    title: 'Héros Épique (300 Pts)',
    description: 'Cumuler 300 points au total',
    icon: '🔥',
    tier: 'or',
    category: 'Score',
  },
  {
    id: 'legende_500',
    title: 'Légende Vivante (500 Pts)',
    description: 'Cumuler 500 points au total',
    icon: '👑',
    tier: 'diamant',
    category: 'Score',
  },
  {
    id: 'troc_gagnant',
    title: 'Premier Troc',
    description: 'Débloquer son tout premier cadeau dans la boutique',
    icon: '🎁',
    tier: 'bronze',
    category: 'Récompense',
  },
  {
    id: 'champion_cooperation',
    title: 'Champion de la Coopération',
    description: 'Réaliser au moins 1 mission en équipe (mission Coop à plusieurs)',
    icon: '🤝',
    tier: 'or',
    category: 'Coopération',
  },
  {
    id: 'missions_25',
    title: '25 Missions',
    description: 'Valider 25 missions au total',
    icon: '🎯',
    tier: 'argent',
    category: 'Général',
  },
  {
    id: 'missions_100',
    title: 'Centurion des Corvées',
    description: 'Valider 100 missions au total',
    icon: '🏅',
    tier: 'or',
    category: 'Général',
  },
  {
    id: 'missions_250',
    title: '250 Missions',
    description: 'Valider 250 missions au total',
    icon: '💎',
    tier: 'diamant',
    category: 'Général',
  },
  {
    id: 'cuisine_50',
    title: 'Pilier de la Cuisine',
    description: 'Réaliser 50 missions de cuisine',
    icon: '🍳',
    tier: 'or',
    category: 'Cuisine',
  },
  {
    id: 'cuisine_100',
    title: 'Chef Étoilé du Foyer',
    description: 'Réaliser 100 missions de cuisine',
    icon: '👨‍🍳',
    tier: 'diamant',
    category: 'Cuisine',
  },
  {
    id: 'coop_10',
    title: 'Esprit d’Équipe',
    description: 'Réaliser 10 missions en coopération',
    icon: '🤜',
    tier: 'argent',
    category: 'Coopération',
  },
  {
    id: 'coop_50',
    title: 'Duo de Légende',
    description: 'Réaliser 50 missions en coopération',
    icon: '👑',
    tier: 'diamant',
    category: 'Coopération',
  },
  {
    id: 'points_1000',
    title: 'Cap des 1 000',
    description: 'Cumuler 1 000 points au total',
    icon: '🚀',
    tier: 'or',
    category: 'Score',
  },
  {
    id: 'points_2500',
    title: 'Cap des 2 500',
    description: 'Cumuler 2 500 points au total',
    icon: '🌠',
    tier: 'diamant',
    category: 'Score',
  },
  {
    id: 'points_5000',
    title: 'Cap des 5 000',
    description: 'Cumuler 5 000 points au total',
    icon: '🌌',
    tier: 'diamant',
    category: 'Score',
  },
  {
    id: 'troc_5',
    title: 'Habitué de la Boutique',
    description: 'Débloquer 5 récompenses',
    icon: '🛍️',
    tier: 'argent',
    category: 'Récompense',
  },
];


export function getMemberBadgeProgress(member: FamilyMember, state: FamilyState): MemberBadgeProgress[] {
  const memberSubmissions = state.submissions.filter(
    (s) => s.status === 'validee' && (s.participantIds && s.participantIds.length > 0 ? s.participantIds.includes(member.id) : s.submittedBy === member.id)
  );

  const totalValidated = memberSubmissions.length + (member.baselineMissions || 0);

  const baseCat = member.baselineCategories || {};
  const storageChores =
    memberSubmissions.filter((s) => s.taskCategory === 'chambre' || s.taskCategory === 'menage').length +
    (baseCat['chambre'] || 0) +
    (baseCat['menage'] || 0);

  const kitchenChores =
    memberSubmissions.filter((s) => s.taskCategory === 'cuisine').length + (baseCat['cuisine'] || 0);

  const petChores =
    memberSubmissions.filter((s) => s.taskCategory === 'animaux').length + (baseCat['animaux'] || 0);

  const schoolChores =
    memberSubmissions.filter((s) => s.taskCategory === 'ecole').length + (baseCat['ecole'] || 0);

  const coopChores =
    memberSubmissions.filter((s) => s.isCoop || (s.participantIds && s.participantIds.length > 1)).length +
    (member.baselineCoop || 0);

  const distinctCategories = new Set(memberSubmissions.map((s) => s.taskCategory)).size;

  const memberClaims =
    (state.rewardClaims || []).filter((c) => c.claimedBy === member.id).length +
    (member.baselineClaims || 0);

  const totalEarned = member.totalEarnedPoints || 0;

  return ALL_BADGES.map((badge) => {
    let progress = 0;
    let max = 1;

    switch (badge.id) {
      case 'premiere_corvee':
        progress = totalValidated;
        max = 1;
        break;
      case 'apprenti_5':
        progress = totalValidated;
        max = 5;
        break;
      case 'dix_corvees':
        progress = totalValidated;
        max = 10;
        break;
      case 'maitre_du_rangement':
        progress = storageChores;
        max = 5;
        break;
      case 'as_cuisine':
        progress = kitchenChores;
        max = 5;
        break;
      case 'ami_animaux':
        progress = petChores;
        max = 3;
        break;
      case 'as_devoirs':
        progress = schoolChores;
        max = 3;
        break;
      case 'touche_a_tout':
        progress = distinctCategories;
        max = 3;
        break;
      case 'club_100':
        progress = totalEarned;
        max = 100;
        break;
      case 'heros_300':
        progress = totalEarned;
        max = 300;
        break;
      case 'legende_500':
        progress = totalEarned;
        max = 500;
        break;
      case 'troc_gagnant':
        progress = memberClaims;
        max = 1;
        break;
      case 'champion_cooperation':
        progress = coopChores;
        max = 1;
        break;
      case 'missions_25':
        progress = totalValidated;
        max = 25;
        break;
      case 'missions_100':
        progress = totalValidated;
        max = 100;
        break;
      case 'missions_250':
        progress = totalValidated;
        max = 250;
        break;
      case 'cuisine_50':
        progress = kitchenChores;
        max = 50;
        break;
      case 'cuisine_100':
        progress = kitchenChores;
        max = 100;
        break;
      case 'coop_10':
        progress = coopChores;
        max = 10;
        break;
      case 'coop_50':
        progress = coopChores;
        max = 50;
        break;
      case 'points_1000':
        progress = totalEarned;
        max = 1000;
        break;
      case 'points_2500':
        progress = totalEarned;
        max = 2500;
        break;
      case 'points_5000':
        progress = totalEarned;
        max = 5000;
        break;
      case 'troc_5':
        progress = memberClaims;
        max = 5;
        break;
    }

    const clamped = Math.min(progress, max);
    const unlocked = progress >= max;
    const percentage = Math.round((clamped / max) * 100);

    return {
      badge,
      unlocked,
      progress,
      max,
      percentage,
    };
  });
}
