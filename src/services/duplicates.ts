import type { ChoreSubmission } from '../types.ts';

/**
 * Soumissions déjà déclarées pour la même tâche, le même jour, par au
 * moins un des participants sélectionnés (validées ou en attente).
 * Sert à avertir avant un doublon, sans l'interdire : certaines tâches
 * se font légitimement deux fois dans la journée.
 */
export function findSameDayDuplicates(
  submissions: ChoreSubmission[],
  taskId: string,
  participantIds: string[],
  completedDate: string
): ChoreSubmission[] {
  if (!taskId || participantIds.length === 0 || !completedDate) return [];
  return submissions.filter((s) => {
    if (s.taskId !== taskId) return false;
    if (s.status === 'rejetee') return false;
    if ((s.completedDate || '').slice(0, 10) !== completedDate.slice(0, 10)) return false;
    const ids = s.participantIds && s.participantIds.length > 0 ? s.participantIds : [s.submittedBy];
    return ids.some((id) => participantIds.includes(id));
  });
}
