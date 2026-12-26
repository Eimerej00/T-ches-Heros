import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_STATE, applyLocalAction } from './defaultState.ts';
import { reconcileWithIncoming } from './reconcile.ts';
import { findSameDayDuplicates } from './duplicates.ts';
import type { FamilyState } from '../types.ts';

const clone = (s: FamilyState): FamilyState => JSON.parse(JSON.stringify(s));
const joueur = (s: FamilyState) => s.members.find((m) => m.role === 'joueur')!;
const tuteur = (s: FamilyState) => s.members.find((m) => m.role === 'tuteur')!;

function stateWithValidated(points = 30): FamilyState {
  const s = clone(INITIAL_STATE);
  const kid = joueur(s);
  const task = s.tasks[0];
  task.points = points;
  const submitted = applyLocalAction(s, 'SUBMIT_CHORE', {
    submissionId: 'sub-test-1',
    taskId: task.id,
    memberId: kid.id,
    participantIds: [kid.id],
    completedDate: '2026-12-21',
  });
  assert.equal(submitted.success, true);
  const validated = applyLocalAction(submitted.state, 'VALIDATE_SUBMISSION', {
    submissionId: 'sub-test-1',
    guardianId: tuteur(s).id,
  });
  assert.equal(validated.success, true);
  return validated.state;
}

test('soumission validée : points crédités une seule fois après réconciliation', () => {
  const cloud = stateWithValidated(30);
  const { state } = reconcileWithIncoming(clone(INITIAL_STATE), cloud);
  const kid = joueur(state);
  assert.equal(kid.totalEarnedPoints, 30);
  assert.equal(kid.points, 30);
});

test('réconciliation : une soumission locale absente du cloud est conservée et signalée', () => {
  const local = stateWithValidated(30);
  const cloud = clone(INITIAL_STATE); // cloud en retard, sans la soumission
  const { state, needsCloudWriteback } = reconcileWithIncoming(local, cloud);
  assert.equal(state.submissions.some((s) => s.id === 'sub-test-1'), true);
  assert.equal(needsCloudWriteback, true);
  assert.equal(joueur(state).totalEarnedPoints, 30);
});

test('réconciliation : un statut validé local écrase un statut en attente cloud', () => {
  const local = stateWithValidated(30);
  const cloud = clone(local);
  cloud.submissions[0].status = 'en_attente';
  const { state, needsCloudWriteback } = reconcileWithIncoming(local, cloud);
  assert.equal(state.submissions[0].status, 'validee');
  assert.equal(needsCloudWriteback, true);
});

test('réconciliation idempotente : rejouer ne double pas les points', () => {
  const cloud = stateWithValidated(30);
  const once = reconcileWithIncoming(clone(INITIAL_STATE), cloud).state;
  const twice = reconcileWithIncoming(once, cloud).state;
  assert.equal(joueur(twice).totalEarnedPoints, 30);
  assert.equal(twice.submissions.length, once.submissions.length);
});

test('coop : les points sont partagés entre participants', () => {
  const s = clone(INITIAL_STATE);
  const kids = s.members.filter((m) => m.role === 'joueur');
  assert.ok(kids.length >= 2);
  const task = s.tasks[0];
  task.points = 31;
  const submitted = applyLocalAction(s, 'SUBMIT_CHORE', {
    submissionId: 'sub-coop',
    taskId: task.id,
    memberId: kids[0].id,
    participantIds: [kids[0].id, kids[1].id],
    completedDate: '2026-12-21',
  });
  const validated = applyLocalAction(submitted.state, 'VALIDATE_SUBMISSION', {
    submissionId: 'sub-coop',
    guardianId: tuteur(s).id,
  });
  const { state } = reconcileWithIncoming(clone(INITIAL_STATE), validated.state);
  for (const kid of state.members.filter((m) => m.role === 'joueur')) {
    assert.equal(kid.totalEarnedPoints, 16); // ceil(31 / 2)
  }
});

test('récompense : le solde baisse, le total gagné ne bouge pas', () => {
  const s = stateWithValidated(100);
  const kid = joueur(s);
  const reward = s.rewards[0];
  reward.cost = 40;
  const claimed = applyLocalAction(s, 'CLAIM_REWARD', { rewardId: reward.id, memberId: kid.id });
  assert.equal(claimed.success, true);
  const { state } = reconcileWithIncoming(clone(INITIAL_STATE), claimed.state);
  assert.equal(joueur(state).totalEarnedPoints, 100);
  assert.equal(joueur(state).points, 60);
});

test('récompense refusée si solde insuffisant', () => {
  const s = stateWithValidated(10);
  const reward = s.rewards[0];
  reward.cost = 40;
  const claimed = applyLocalAction(s, 'CLAIM_REWARD', {
    rewardId: reward.id,
    memberId: joueur(s).id,
  });
  assert.equal(claimed.success, false);
});

test('doublon du jour : détecté pour le même participant, ignoré si rejeté ou autre jour', () => {
  const s = stateWithValidated(30);
  const kid = joueur(s);
  const taskId = s.submissions[0].taskId;
  assert.equal(findSameDayDuplicates(s.submissions, taskId, [kid.id], '2026-12-21').length, 1);
  assert.equal(findSameDayDuplicates(s.submissions, taskId, [kid.id], '2026-12-22').length, 0);
  const other = s.members.find((m) => m.id !== kid.id)!;
  assert.equal(findSameDayDuplicates(s.submissions, taskId, [other.id], '2026-12-21').length, 0);
  s.submissions[0].status = 'rejetee';
  assert.equal(findSameDayDuplicates(s.submissions, taskId, [kid.id], '2026-12-21').length, 0);
});

import { planArchive } from './archive.ts';

test('archivage : points inchangés, anciennes missions sorties, en attente conservées', () => {
  const s = stateWithValidated(30); // mission du 2026-12-21
  const kid = joueur(s);
  // une vieille mission validée + une vieille en attente
  const old = JSON.parse(JSON.stringify(s.submissions[0]));
  old.id = 'sub-old';
  old.completedDate = '2026-09-01';
  old.points = 50;
  old.pointsPerParticipant = 50;
  const pending = JSON.parse(JSON.stringify(old));
  pending.id = 'sub-pending-old';
  pending.status = 'en_attente';
  s.submissions.push(old, pending);

  const before = reconcileWithIncoming(clone(INITIAL_STATE), s).state;
  assert.equal(joueur(before).totalEarnedPoints, 80);

  const plan = planArchive(s, '2026-10-22');
  assert.equal(plan.archivedSubmissions, 1);
  assert.equal(plan.chunks[0].month, '2026-09');
  assert.equal(plan.newState.submissions.some((x) => x.id === 'sub-pending-old'), true);
  assert.equal(plan.newState.submissions.some((x) => x.id === 'sub-old'), false);

  const after = reconcileWithIncoming(clone(INITIAL_STATE), plan.newState).state;
  assert.equal(joueur(after).totalEarnedPoints, 80);
  assert.equal(joueur(after).points, 80);
  assert.equal(joueur(after).baselineMissions, 1);
  void kid;
});

test('archivage idempotent et anti-résurrection depuis un appareil en retard', () => {
  const s = stateWithValidated(30);
  const old = JSON.parse(JSON.stringify(s.submissions[0]));
  old.id = 'sub-old';
  old.completedDate = '2026-09-01';
  s.submissions.push(old);
  const plan = planArchive(s, '2026-10-22');
  const second = planArchive(plan.newState, '2026-10-22');
  assert.equal(second.archivedSubmissions, 0);
  // un appareil resté sur l'ancien état ne réinjecte pas la mission archivée
  const merged = reconcileWithIncoming(s, plan.newState).state;
  assert.equal(merged.submissions.some((x) => x.id === 'sub-old'), false);
});

import { calculateLevel, getLevelProgress } from './defaultState.ts';
import { getMemberBadgeProgress } from './badges.ts';
import { getFamilyGoalProgress } from './familyGoal.ts';

test('niveaux déplafonnés : progression au-delà de 1 000 points', () => {
  assert.equal(calculateLevel(0).level, 1);
  assert.equal(calculateLevel(1000).level, 8);
  assert.equal(calculateLevel(1642).level, 9);
  assert.equal(calculateLevel(4179).level, 12);
  const p = getLevelProgress(1642);
  assert.equal(p.nextLevelAt, 2200);
  assert.ok(p.progressPercent > 0 && p.progressPercent < 100);
});

test('badges progressifs et compteurs archivés', () => {
  const s = stateWithValidated(30);
  const kid = joueur(s);
  kid.baselineMissions = 99;
  kid.totalEarnedPoints = 2600;
  const badges = getMemberBadgeProgress(kid, s);
  const byId = (id: string) => badges.find((b) => b.badge.id === id)!;
  assert.equal(byId('missions_100').unlocked, true); // 99 archivées + 1 récente
  assert.equal(byId('missions_250').unlocked, false);
  assert.equal(byId('points_2500').unlocked, true);
});

test('objectif familial mensuel : somme du mois en cours uniquement', () => {
  const s = stateWithValidated(30); // 2026-12-21
  const goal = getFamilyGoalProgress(s, new Date('2026-12-25T12:00:00'));
  assert.ok(goal);
  assert.equal(goal.earned, 30);
  assert.equal(goal.goal, 4500);
  assert.equal(goal.reached, false);
  s.settings.monthlyGoalPoints = 0;
  assert.equal(getFamilyGoalProgress(s, new Date('2026-12-25T12:00:00')), null);
});

import { getTodayPlan, weekStart } from './today.ts';

test("plan du jour : quotidiennes, hebdo de la semaine et rotation", () => {
  const s = clone(INITIAL_STATE);
  const kids = s.members.filter((m) => m.role === 'joueur');
  const daily = s.tasks.find((t) => t.frequency === 'quotidien') || s.tasks[0];
  daily.frequency = 'quotidien';
  const weekly = s.tasks.find((t) => t.id !== daily.id)!;
  weekly.frequency = 'hebdo';
  const now = new Date('2026-12-25T12:00:00'); // vendredi
  assert.equal(weekStart(now), '2026-12-21');
  // le premier enfant a fait la quotidienne hier, personne aujourd'hui
  s.submissions.push({
    id: 'sub-hier', taskId: daily.id, taskTitle: daily.title, taskIcon: daily.icon,
    taskCategory: daily.category, submittedBy: kids[0].id, submittedByName: kids[0].name,
    participantIds: [kids[0].id], participantNames: [kids[0].name],
    points: daily.points, status: 'validee',
    submittedAt: '2026-12-24T10:00:00', completedDate: '2026-12-24',
  } as never);
  // l'hebdo déjà faite cette semaine
  s.submissions.push({
    id: 'sub-hebdo', taskId: weekly.id, taskTitle: weekly.title, taskIcon: weekly.icon,
    taskCategory: weekly.category, submittedBy: kids[1].id, submittedByName: kids[1].name,
    participantIds: [kids[1].id], participantNames: [kids[1].name],
    points: weekly.points, status: 'validee',
    submittedAt: '2026-12-22T10:00:00', completedDate: '2026-12-22',
  } as never);
  const plan = getTodayPlan(s, now);
  const dailyItem = plan.daily.find((i) => i.task.id === daily.id)!;
  assert.equal(dailyItem.status, 'todo');
  assert.equal(dailyItem.suggestedMemberId, kids[1].id); // rotation vers l'autre
  const weeklyItem = plan.weekly.find((i) => i.task.id === weekly.id)!;
  assert.equal(weeklyItem.status, 'done');
});

import { sortTodayItems } from './today.ts';

test('tri du jour : plus effectuées d’abord, puis points, puis A–Z', () => {
  const s = clone(INITIAL_STATE);
  const kids = s.members.filter((m) => m.role === 'joueur');
  const [t1, t2] = s.tasks;
  t1.frequency = 'quotidien'; t1.title = 'Zèbre'; t1.points = 10;
  t2.frequency = 'quotidien'; t2.title = 'Alpha'; t2.points = 90;
  s.tasks.forEach((t) => { if (t.id !== t1.id && t.id !== t2.id) t.frequency = 'libre'; });
  for (let i = 0; i < 3; i++) {
    s.submissions.push({
      id: `sub-freq-${i}`, taskId: t1.id, taskTitle: t1.title, taskIcon: t1.icon,
      taskCategory: t1.category, submittedBy: kids[0].id, submittedByName: kids[0].name,
      participantIds: [kids[0].id], participantNames: [kids[0].name],
      points: 10, status: 'validee', submittedAt: '2026-12-20T10:00:00', completedDate: '2026-12-20',
    } as never);
  }
  const plan = getTodayPlan(s, new Date('2026-12-25T12:00:00'));
  assert.equal(plan.daily[0].task.id, t1.id); // plus effectuée d'abord par défaut
  assert.equal(plan.daily[0].usageCount, 3);
  assert.equal(sortTodayItems(plan.daily, 'points')[0].task.id, t2.id);
  assert.equal(sortTodayItems(plan.daily, 'alpha')[0].task.id, t2.id);
});
