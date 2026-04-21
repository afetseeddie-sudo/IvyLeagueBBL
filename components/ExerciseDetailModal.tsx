// EXERCISE DETAIL MODAL
// A bottom-sheet modal that shows everything about a specific exercise:
// the muscle sub-target it hits, WHY it hits it, proper form cue,
// equipment needed, difficulty, and a context-sensitive action button.
//
// Used in two places:
//   • schedule-setup — shows "Add to My Schedule" / "Remove from Schedule"
//   • log screen     — shows "Got It" (exercise is already being tracked)
//
// Usage:
//   <ExerciseDetailModal
//     exercise={selectedExercise}   // null = hidden
//     mode="schedule"
//     isAdded={isAlreadyInList}
//     onAddToSchedule={() => addIt()}
//     onRemoveFromSchedule={() => removeIt()}
//     onClose={() => setSelectedExercise(null)}
//   />

import React from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Modal,
} from 'react-native';
import { colors, spacing, fontSize, borderRadius } from '@/constants/theme';
import { LibraryExercise } from '@/lib/exerciseLibrary';

// ─── PROPS ────────────────────────────────────────────────────────────────────

interface Props {
  /** The exercise to display. Pass null to hide the modal. */
  exercise: LibraryExercise | null;
  /** 'schedule' shows add/remove buttons; 'log' shows a close button. */
  mode: 'schedule' | 'log';
  /** Whether this exercise is already in the current day's list. */
  isAdded?: boolean;
  /** Called when user taps "Add to My Schedule". */
  onAddToSchedule?: () => void;
  /** Called when user taps "Remove from Schedule". */
  onRemoveFromSchedule?: () => void;
  /** Called to close the modal (all buttons + tap-outside). */
  onClose: () => void;
}

// ─── COLOUR MAPS ─────────────────────────────────────────────────────────────

const DIFFICULTY_COLORS = {
  beginner:     { bg: '#d8f3dc', text: '#2d6a4f', label: 'Beginner'     },
  intermediate: { bg: '#fff3cd', text: '#9a5f0f', label: 'Intermediate' },
  advanced:     { bg: '#fde8ea', text: '#c1121f', label: 'Advanced'      },
};

const EQUIPMENT_EMOJI: Record<string, string> = {
  barbell:          '🏋️',
  dumbbell:         '💪',
  cable:            '🔗',
  bodyweight:       '🤸',
  machine:          '⚙️',
  'resistance band': '🎀',
  kettlebell:       '🫙',
  'smith machine':  '🔩',
  trx:              '🧶',
  plate:            '⭕',
  bench:            '🛏️',
};

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export default function ExerciseDetailModal({
  exercise,
  mode,
  isAdded = false,
  onAddToSchedule,
  onRemoveFromSchedule,
  onClose,
}: Props) {
  if (!exercise) return null;

  const diff = DIFFICULTY_COLORS[exercise.difficulty] ?? DIFFICULTY_COLORS.beginner;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      {/* Tap outside to close */}
      <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={onClose}>
        {/* Stop propagation so tapping the card doesn't close it */}
        <TouchableOpacity activeOpacity={1} onPress={e => e.stopPropagation()}>
          <View style={styles.card}>
            <ScrollView showsVerticalScrollIndicator={false} bounces={false}>

              {/* ── HEADER ──────────────────────────────────────────────── */}
              <View style={styles.header}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.exerciseName}>{exercise.name}</Text>
                  <Text style={styles.muscleGroup}>{exercise.muscleGroup}</Text>
                </View>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Text style={styles.closeBtnText}>✕</Text>
                </TouchableOpacity>
              </View>

              {/* ── SUB-TARGET CHIP ─────────────────────────────────────── */}
              <View style={styles.subTargetRow}>
                <View style={styles.subTargetChip}>
                  <Text style={styles.subTargetChipText}>🎯  Targets: {exercise.subTarget}</Text>
                </View>
              </View>

              {/* ── WHY IT WORKS ────────────────────────────────────────── */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Why this exercise works</Text>
                <Text style={styles.sectionBody}>{exercise.emphasis}</Text>
              </View>

              {/* ── HOW TO DO IT ────────────────────────────────────────── */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Proper form</Text>
                <Text style={styles.sectionBody}>{exercise.description}</Text>
              </View>

              {/* ── METADATA ROW ────────────────────────────────────────── */}
              <View style={styles.metaRow}>
                {/* Difficulty badge */}
                <View style={[styles.diffBadge, { backgroundColor: diff.bg }]}>
                  <Text style={[styles.diffText, { color: diff.text }]}>{diff.label}</Text>
                </View>

                {/* Equipment tags */}
                {exercise.equipment.map(eq => (
                  <View key={eq} style={styles.equipTag}>
                    <Text style={styles.equipText}>
                      {EQUIPMENT_EMOJI[eq] ?? '🏃'}{' '}{eq}
                    </Text>
                  </View>
                ))}
              </View>

              {/* ── ACTION BUTTON ───────────────────────────────────────── */}
              {mode === 'schedule' && (
                isAdded ? (
                  <TouchableOpacity
                    style={styles.removeBtn}
                    onPress={() => { onRemoveFromSchedule?.(); onClose(); }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.removeBtnText}>Remove from Schedule</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={styles.addBtn}
                    onPress={() => { onAddToSchedule?.(); onClose(); }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.addBtnText}>Add to My Schedule</Text>
                  </TouchableOpacity>
                )
              )}

              {mode === 'log' && (
                <TouchableOpacity style={styles.addBtn} onPress={onClose} activeOpacity={0.8}>
                  <Text style={styles.addBtnText}>Got It</Text>
                </TouchableOpacity>
              )}

              {/* Bottom padding for safe area */}
              <View style={{ height: spacing.xl }} />
            </ScrollView>
          </View>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

// ─── STYLES ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: colors.white,
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,
    padding: spacing.lg,
    paddingBottom: 0,
    maxHeight: '85%',
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  exerciseName: {
    fontSize: fontSize.xl,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 2,
  },
  muscleGroup: {
    fontSize: fontSize.sm,
    color: colors.midGray,
    fontWeight: '600',
  },
  closeBtn: {
    width: 32, height: 32,
    borderRadius: 16,
    backgroundColor: colors.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: fontSize.sm,
    color: colors.darkGray,
    fontWeight: '700',
  },

  // Sub-target
  subTargetRow: { marginBottom: spacing.md },
  subTargetChip: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primary + '14',
    borderRadius: borderRadius.round,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderColor: colors.primary + '40',
  },
  subTargetChipText: {
    fontSize: fontSize.sm,
    fontWeight: '700',
    color: colors.primary,
  },

  // Sections
  section: { marginBottom: spacing.md },
  sectionTitle: {
    fontSize: fontSize.xs,
    fontWeight: '800',
    color: colors.darkGray,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: spacing.xs,
  },
  sectionBody: {
    fontSize: fontSize.md,
    color: colors.black,
    lineHeight: 22,
  },

  // Meta
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  diffBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: borderRadius.round,
  },
  diffText: {
    fontSize: fontSize.xs,
    fontWeight: '700',
  },
  equipTag: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: borderRadius.round,
    backgroundColor: colors.offWhite,
    borderWidth: 1,
    borderColor: colors.lightGray,
  },
  equipText: {
    fontSize: fontSize.xs,
    color: colors.darkGray,
    fontWeight: '500',
  },

  // Action buttons
  addBtn: {
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  addBtnText: {
    color: colors.white,
    fontSize: fontSize.md,
    fontWeight: '700',
  },
  removeBtn: {
    borderRadius: borderRadius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.error,
  },
  removeBtnText: {
    color: colors.error,
    fontSize: fontSize.md,
    fontWeight: '700',
  },
});
