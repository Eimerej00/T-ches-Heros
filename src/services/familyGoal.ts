import type { FamilyState } from '../types.ts';

export const DEFAULT_MONTHLY_GOAL = 4500;

export interface FamilyGoalProgress {
  goal: number;
  earned: number;
  percent: number;
  missions: number;
  monthLabel: string;
  reached: boolean;
}

/**
 * Objectif familial coopératif du mois en cours : somme des points des
 * missions validées ce mois-ci, tous membres confondus. Aucune pénalité
 * si l'objectif n'est pas atteint, c'est un cap commun, pas une sanction.
 */
export function getFamilyGoalProgress(
  state: FamilyState,
  now = new Date()
): FamilyGoalProgress | null {
  const goal = state.settings.monthlyGoalPoints ?? DEFAULT_MONTHLY_GOAL;
  if (!goal || goal <= 0) return null;
  const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let earned = 0;
  let missions = 0;
  state.submissions
    .filter((s) => s.status === 'validee' && (s.completedDate || '').startsWith(monthPrefix))
    .forEach((s) => {
      const ids = s.participantIds && s.participantIds.length > 0 ? s.participantIds : [s.submittedBy];
      const pts =
        s.pointsPerParticipant !== undefined
          ? s.pointsPerParticipant
          : s.isCoop
            ? Math.ceil((s.points || 0) / ids.length)
            : s.points || 0;
      earned += pts * ids.length;
      missions += 1;
    });
  return {
    goal,
    earned,
    percent: Math.min(100, Math.round((earned / goal) * 100)),
    missions,
    monthLabel: now.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }),
    reached: earned >= goal,
  };
}
