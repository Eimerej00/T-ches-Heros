export type Role = 'tuteur' | 'joueur';

export interface FamilyMember {
  id: string;
  name: string;
  role: Role;
  avatar: string;
  color: string;
  points: number;
  totalEarnedPoints: number;
  level: number;
  title: string;
  createdAt: string;
  // Soldes figés des soumissions archivées (documents families/archive-YYYY-MM),
  // ajoutés aux points recalculés depuis l'historique récent.
  baselineEarned?: number;
  baselineSpent?: number;
  baselineMissions?: number;
  baselineClaims?: number;
  baselineCoop?: number;
  baselineCategories?: Record<string, number>;
}

export type TaskCategory = 'cuisine' | 'chambre' | 'animaux' | 'menage' | 'ecole' | 'quotidien' | 'jardin' | 'bonus' | 'malus';

export type TaskFrequency = 'quotidien' | 'hebdo' | 'libre';

export interface ChoreTask {
  id: string;
  title: string;
  description?: string;
  points: number;
  category: TaskCategory;
  targetType: 'general' | 'personnel';
  assignedTo: string[]; // Member IDs if personal, empty if general
  icon: string;
  frequency: TaskFrequency;
  createdBy: string;
  createdAt: string;
  isActive: boolean;
}

export type SubmissionStatus = 'en_attente' | 'validee' | 'rejetee';

export interface ChoreSubmission {
  id: string;
  taskId: string;
  taskTitle: string;
  taskCategory: TaskCategory;
  taskIcon: string;
  points: number;
  isCoop?: boolean;
  participantIds?: string[];
  participantNames?: string[];
  pointsPerParticipant?: number;
  submittedBy: string; // Primary submitter ID who performed the task
  submittedByName: string;
  completedDate: string; // YYYY-MM-DD
  completedDateLabel: string; // e.g. "Aujourd'hui", "Hier", "Lundi 5 oct."
  submittedAt: string; // ISO timestamp
  note?: string;
  status: SubmissionStatus;
  validatedBy?: string; // Guardian Member ID
  validatedByName?: string;
  validatedAt?: string;
  rejectionReason?: string;
}

export interface RewardItem {
  id: string;
  title: string;
  description: string;
  cost: number;
  icon: string;
  category: string;
  timesClaimed: number;
}

export interface RewardClaim {
  id: string;
  rewardId: string;
  rewardTitle: string;
  rewardIcon: string;
  cost: number;
  claimedBy: string;
  claimedByName: string;
  claimedAt: string;
  status: 'en_attente' | 'accorde' | 'utilise';
}

export interface FamilySettings {
  familyName: string;
  familyCode: string;
  guardianPin: string;
  requirePinForValidation: boolean;
  // Objectif familial coopératif mensuel en points validés (0 = désactivé).
  monthlyGoalPoints?: number;
}

export interface FamilyState {
  settings: FamilySettings;
  members: FamilyMember[];
  tasks: ChoreTask[];
  submissions: ChoreSubmission[];
  rewards: RewardItem[];
  rewardClaims: RewardClaim[];
  lastUpdated: number;
  // Identifiants des soumissions déplacées dans les documents d'archive :
  // empêche un appareil en retard de les réinjecter dans le document principal.
  archivedSubmissionIds?: string[];
  // Mois archivés présents dans Firestore (documents families/archive-YYYY-MM).
  archives?: string[];
}
