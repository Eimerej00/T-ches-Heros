import type { FamilyState, FamilyMember, ChoreSubmission, ChoreTask, RewardClaim } from '../types.ts';
import { INITIAL_STATE, calculateLevel, getLevelProgress } from './defaultState.ts';

/**
 * Réconciliation pure (sans accès réseau ni stockage) entre l'état local
 * et un état entrant (cloud ou action locale) : aucune soumission n'est
 * perdue, les points sont recalculés de façon déterministe depuis
 * l'historique, identiques sur tous les appareils.
 * Extraite de api.ts pour être couverte par des tests unitaires.
 */

export function reconcileWithIncoming(
current: FamilyState | null,
incoming: FamilyState
): { state: FamilyState; needsCloudWriteback: boolean } {
if (!current) {
  return { state: incoming, needsCloudWriteback: false };
}

  const submissionsMap = new Map<string, ChoreSubmission>();
  let missingInIncoming = false;

  // 1. Add all incoming submissions
  (incoming.submissions || []).forEach((s) => submissionsMap.set(s.id, s));

  // 2. Preserve any local submissions that incoming didn't have (e.g. submitted on this device)
  (current.submissions || []).forEach((s) => {
    if (!submissionsMap.has(s.id)) {
      submissionsMap.set(s.id, s);
      missingInIncoming = true;
    } else {
      // If current has validated/rejected status while incoming is still en_attente, keep the newer status
      const existing = submissionsMap.get(s.id)!;
      if (s.status !== 'en_attente' && existing.status === 'en_attente') {
        submissionsMap.set(s.id, s);
        missingInIncoming = true;
      }
    }
  });

  const archivedIds = new Set([
    ...(incoming.archivedSubmissionIds || []),
    ...(current.archivedSubmissionIds || []),
  ]);
  archivedIds.forEach((id) => submissionsMap.delete(id));

  const mergedSubmissions = Array.from(submissionsMap.values()).sort((a, b) => {
    const tA = new Date(a.submittedAt || a.completedDate || 0).getTime();
    const tB = new Date(b.submittedAt || b.completedDate || 0).getTime();
    return tB - tA;
  });

  // Merge reward claims
  const claimsMap = new Map<string, RewardClaim>();
  (incoming.rewardClaims || []).forEach((c) => claimsMap.set(c.id, c));
  (current.rewardClaims || []).forEach((c) => {
    if (!claimsMap.has(c.id)) {
      claimsMap.set(c.id, c);
      missingInIncoming = true;
    }
  });
  const mergedClaims = Array.from(claimsMap.values()).sort((a, b) => {
    const tA = new Date(a.claimedAt || 0).getTime();
    const tB = new Date(b.claimedAt || 0).getTime();
    return tB - tA;
  });

  // Merge tasks (keep all tasks created or modified)
  const tasksMap = new Map<string, ChoreTask>();
  (incoming.tasks || []).forEach((t) => tasksMap.set(t.id, t));
  (current.tasks || []).forEach((t) => {
    if (!tasksMap.has(t.id)) {
      tasksMap.set(t.id, t);
      missingInIncoming = true;
    }
  });
  const mergedTasks = Array.from(tasksMap.values());

  // Merge members list
  const membersMap = new Map<string, FamilyMember>();
  (incoming.members || []).forEach((m) => membersMap.set(m.id, { ...m }));
  (current.members || []).forEach((m) => {
    if (!membersMap.has(m.id)) {
      membersMap.set(m.id, { ...m });
      missingInIncoming = true;
    }
  });

  // Ensure all canonical members exist (Maman, Papa, Philéas, Giliane)
  INITIAL_STATE.members.forEach((initM) => {
    if (!membersMap.has(initM.id)) {
      membersMap.set(initM.id, { ...initM });
      missingInIncoming = true;
    }
  });

  // Synchronize member points deterministically across ALL devices:
  // Every member's points and totalEarnedPoints are calculated based on the merged submissions and claims,
  // guaranteeing that ALL family phones display the EXACT same scores for every player!
  const mergedMembers = Array.from(membersMap.values()).map((m) => {
    // Les points des soumissions archivées vivent dans le solde figé du membre.
    let earned = m.baselineEarned || 0;
    let spendable = (m.baselineEarned || 0) - (m.baselineSpent || 0);

    mergedSubmissions
      .filter((s) => s.status === 'validee')
      .forEach((s) => {
        const isParticipant =
          (s.participantIds && s.participantIds.includes(m.id)) ||
          s.submittedBy === m.id;
        if (!isParticipant) return;

        const count = s.participantIds && s.participantIds.length > 0 ? s.participantIds.length : 1;
        const pts = s.pointsPerParticipant !== undefined ? s.pointsPerParticipant : (s.isCoop ? Math.ceil((s.points || 0) / count) : (s.points || 0));

        earned += pts;
        spendable += pts;
      });

    // Deduct spent reward claims
    mergedClaims.forEach((c) => {
      if (c.claimedBy === m.id && c.cost) {
        spendable -= c.cost;
      }
    });

    // Scores start strictly from 0 based on history
    const finalTotalEarned = Math.max(0, earned);
    const finalSpendable = Math.max(0, spendable);
    const { level, title } = getLevelProgress(finalTotalEarned);


    return {
      ...m,
      points: finalSpendable,
      totalEarnedPoints: finalTotalEarned,
      level,
      title,
    };
  });

  // Merge rewards catalog
  const mergedRewards = [...(incoming.rewards || current.rewards || [])];
  INITIAL_STATE.rewards.forEach((r) => {
    if (!mergedRewards.some((existing) => existing.id === r.id)) {
      mergedRewards.push(r);
    }
  });

  const reconciled: FamilyState = {
    settings: (incoming.lastUpdated || 0) >= (current.lastUpdated || 0) ? incoming.settings : current.settings,
    members: mergedMembers,
    tasks: mergedTasks,
    submissions: mergedSubmissions,
    rewards: mergedRewards,
    rewardClaims: mergedClaims,
    lastUpdated: Math.max(incoming.lastUpdated || 0, current.lastUpdated || 0, Date.now()),
    archivedSubmissionIds: Array.from(archivedIds),
    archives: Array.from(new Set([...(incoming.archives || []), ...(current.archives || [])])).sort(),
  };

  return { state: reconciled, needsCloudWriteback: missingInIncoming };
}
