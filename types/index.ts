// ─── CORE DATA TYPES ──────────────────────────────────────────────────────────

export interface User {
  id: string;
  name: string;
  avatar_url: string | null;
  push_token: string | null;
  created_at: string;
}

export interface Schedule {
  id: string;
  user_id: string;
  day_of_week: DayOfWeek;
  activity_type: ActivityType;
  is_locked: boolean;
}

// Extended Exercise — now includes sub-target and metadata
export interface Exercise {
  id: string;
  schedule_id: string;
  user_id: string;
  name: string;
  muscle_group: MuscleGroup;
  sub_target: string | null;
  equipment: string | null;
  difficulty: Difficulty | null;
  description: string | null;
}

export interface WorkoutSet {
  weight: number;
  reps: number;
}

export interface WorkoutLog {
  id: string;
  user_id: string;
  date: string;
  exercise_id: string | null;
  sets: WorkoutSet[] | null;
  activity_type: string;
  duration_minutes: number | null;
  notes: string | null;
  log_type: LogType;
  is_skip: boolean;
  is_swap: boolean;
}

export interface WaterLog {
  id: string;
  user_id: string;
  date: string;
  glasses_count: number;
}

export interface Streak {
  id: string;
  user_id: string;
  current_streak: number;
  last_workout_date: string | null;
}

// ─── UNION / ENUM TYPES ───────────────────────────────────────────────────────

export type DayOfWeek = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

// Shoulders added
export type MuscleGroup = 'Arms' | 'Core' | 'Chest' | 'Back' | 'Legs' | 'Shoulders';

export type ActivityType = 'lift' | 'run' | 'hiit' | 'rest';

export type LogType = 'lift' | 'run' | 'hiit' | 'skip' | 'swap' | 'addon';

export type AddonActivity = 'Pilates' | 'Barre' | 'Yoga' | 'Other';

export type Difficulty = 'beginner' | 'intermediate' | 'advanced';

export type Equipment =
  | 'barbell'
  | 'dumbbell'
  | 'cable'
  | 'bodyweight'
  | 'machine'
  | 'resistance band'
  | 'kettlebell'
  | 'smith machine'
  | 'trx'
  | 'plate';

// ─── SUB-TARGET MAP ───────────────────────────────────────────────────────────
// All sub-targets for each muscle group.
// This is the single source of truth used by coverage checking.

export const SUB_TARGETS: Record<MuscleGroup, string[]> = {
  Chest: [
    'Upper chest',
    'Mid chest',
    'Lower chest',
  ],
  Back: [
    'Upper back',
    'Mid back',
    'Lower back',
    'Width',
    'Thickness',
  ],
  Arms: [
    'General',
    'Biceps - Long head',
    'Biceps - Short head',
    'Triceps - Long head',
    'Triceps - Lateral head',
    'Triceps - Medial head',
    'Forearms - Flexors',
    'Forearms - Extensors',
  ],
  Shoulders: [
    'Front delt',
    'Side delt',
    'Rear delt',
  ],
  Core: [
    'Upper abs',
    'Lower abs',
    'Obliques',
    'Deep core',
  ],
  Legs: [
    'Quads',
    'Hamstrings',
    'Glutes',
    'Calves',
    'Adductors',
  ],
};
