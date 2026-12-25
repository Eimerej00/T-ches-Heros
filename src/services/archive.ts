import type { FamilyState, ChoreSubmission, RewardClaim } from '../types.ts';

export interface ArchiveChunk {
  month: string; // YYYY-MM
  submissions: ChoreSubmission[];
  rewardClaims: RewardClaim[];
}

export interface ArchivePlan {
  /** Nouvel état principal, allégé des éléments archivés. */
  newState: FamilyState;
  /** Éléments à écrire dans les documents families/archive-YYYY-MM. */
  chunks: ArchiveChunk[];
  archivedSubmissions: number;
  archivedClaims: number;
}

/**
 * Prépare l'archivage des soumissions et demandes de récompense antérieures
 * à `cutoffDate` (YYYY-MM-DD, exclue), hors éléments en attente.
 *
 * Les points des éléments archivés sont figés dans le solde de départ de
 * chaque membre (baselineEarned/baselineSpent), donc les totaux affichés
 * ne changent pas. Fonction pure : aucun accès réseau, testable.
 */
export function planArchive(state: FamilyState, cutoffDate: string): ArchivePlan {
  const isOld = (date?: string) => Boolean(date) && date!.slice(0, 10) < cutoffDate;

  const oldSubmissions = state.submissions.filter(
    (s) => s.status !== 'en_attente' && isOld(s.completedDate || s.submittedAt)
  );
  const oldIds = new Set(oldSubmissions.map((s) => s.id));
  const oldClaims = (state.rewardClaims || []).filter((c) => isOld(c.claimedAt));
  const oldClaimIds = new Set(oldClaims.map((c) => c.id));

  const chunksMap = new Map<string, ArchiveChunk>();
  const chunkFor = (date: string): ArchiveChunk => {
    const month = date.slice(0, 7);
    if (!chunksMap.has(month)) chunksMap.set(month, { month, submissions: [], rewardClaims: [] });
    return chunksMap.get(month)!;
  };
  oldSubmissions.forEach((s) => chunkFor(s.completedDate || s.submittedAt).submissions.push(s));
  oldClaims.forEach((c) => chunkFor(c.claimedAt).rewardClaims.push(c));

  const members = state.members.map((m) => {
    let baselineEarned = m.baselineEarned || 0;
    let baselineMissions = m.baselineMissions || 0;
    let baselineCoop = m.baselineCoop || 0;
    const baselineCategories: Record<string, number> = { ...(m.baselineCategories || {}) };
    oldSubmissions
      .filter((s) => s.status === 'validee')
      .forEach((s) => {
        const ids = s.participantIds && s.participantIds.length > 0 ? s.participantIds : [s.submittedBy];
        if (!ids.includes(m.id)) return;
        const pts =
          s.pointsPerParticipant !== undefined
            ? s.pointsPerParticipant
            : s.isCoop
              ? Math.ceil((s.points || 0) / ids.length)
              : s.points || 0;
        baselineEarned += pts;
        baselineMissions += 1;
        if (s.isCoop || ids.length > 1) baselineCoop += 1;
        if (s.taskCategory) baselineCategories[s.taskCategory] = (baselineCategories[s.taskCategory] || 0) + 1;
      });
    const baselineSpent =
      (m.baselineSpent || 0) +
      oldClaims.filter((c) => c.claimedBy === m.id).reduce((sum, c) => sum + (c.cost || 0), 0);
    const baselineClaims =
      (m.baselineClaims || 0) + oldClaims.filter((c) => c.claimedBy === m.id).length;
    return { ...m, baselineEarned, baselineSpent, baselineMissions, baselineClaims, baselineCoop, baselineCategories };
  });

  const chunks = Array.from(chunksMap.values()).sort((a, b) => a.month.localeCompare(b.month));
  const newState: FamilyState = {
    ...state,
    members,
    submissions: state.submissions.filter((s) => !oldIds.has(s.id)),
    rewardClaims: (state.rewardClaims || []).filter((c) => !oldClaimIds.has(c.id)),
    archivedSubmissionIds: Array.from(
      new Set([...(state.archivedSubmissionIds || []), ...oldIds])
    ),
    archives: Array.from(
      new Set([...(state.archives || []), ...chunks.map((c) => c.month)])
    ).sort(),
    lastUpdated: Date.now(),
  };

  return {
    newState,
    chunks,
    archivedSubmissions: oldSubmissions.length,
    archivedClaims: oldClaims.length,
  };
}

/** Date limite d'archivage : il y a `days` jours, au format YYYY-MM-DD. */
export function archiveCutoff(days = 60, now = new Date()): string {
  return new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);
}
