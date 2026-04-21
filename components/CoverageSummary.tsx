// COVERAGE SUMMARY COMPONENT
// Shows a visual breakdown of which muscle sub-targets are covered (✓) or
// missing (✗) for the exercises on a given day.
//
// Used at the bottom of Step 2 in schedule-setup so the user can see gaps
// at a glance without waiting for the AI gap popup.
//
// Usage:
//   <CoverageSummary exercises={currentDayExercises} />

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { MuscleGroup, SUB_TARGETS } from '@/types';
import { getByName } from '@/lib/exerciseLibrary';
import { colors, spacing, fontSize, borderRadius } from '@/constants/theme';

// ─── TYPES ────────────────────────────────────────────────────────────────────

interface ExerciseEntry {
  name: string;
  muscleGroup: MuscleGroup;
  subTarget?: string;
}

interface Props {
  exercises: ExerciseEntry[];
}

// ─── ARMS HIERARCHY ───────────────────────────────────────────────────────────
// Groups Arms sub-targets under their parent section for a cleaner display.

const ARMS_SECTIONS: { label: string; prefix: string }[] = [
  { label: 'General',  prefix: 'General'   },
  { label: 'Biceps',   prefix: 'Biceps'    },
  { label: 'Triceps',  prefix: 'Triceps'   },
  { label: 'Forearms', prefix: 'Forearms'  },
];

// ─── COLOUR MAP ───────────────────────────────────────────────────────────────
// One accent colour per muscle group for the coverage dots and check marks.

const MUSCLE_COLORS: Record<MuscleGroup, string> = {
  Chest:     '#4361ee',
  Back:      '#2d6a4f',
  Arms:      '#e63946',
  Shoulders: '#f4a261',
  Core:      '#9b5de5',
  Legs:      '#00b4d8',
};

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export default function CoverageSummary({ exercises }: Props) {
  // Build the unique list of muscle groups being trained today (preserve order)
  const muscleGroups = Array.from(
    new Set(exercises.map(e => e.muscleGroup))
  ) as MuscleGroup[];

  if (muscleGroups.length === 0) return null;

  /**
   * For a given muscle group, return the set of sub-targets that are already
   * covered by today's exercises. Uses the stored subTarget on the entry
   * first; falls back to looking up the exercise in the library.
   */
  function getCovered(mg: MuscleGroup): Set<string> {
    const covered = new Set<string>();
    for (const ex of exercises) {
      if (ex.muscleGroup !== mg) continue;
      const subTarget = ex.subTarget ?? getByName(ex.name)?.subTarget;
      if (subTarget) covered.add(subTarget);
    }
    return covered;
  }

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>MUSCLE COVERAGE</Text>

      {muscleGroups.map(mg => {
        const allSubTargets = SUB_TARGETS[mg] ?? [];
        const covered = getCovered(mg);
        const coveredCount = allSubTargets.filter(st => covered.has(st)).length;
        const color = MUSCLE_COLORS[mg];

        return (
          <View key={mg} style={styles.group}>
            {/* Group header: coloured dot + name + score */}
            <View style={styles.groupHeader}>
              <View style={[styles.colorDot, { backgroundColor: color }]} />
              <Text style={styles.groupName}>{mg.toUpperCase()}</Text>
              <Text style={styles.score}>
                {coveredCount}/{allSubTargets.length} covered
              </Text>
            </View>

            {mg === 'Arms' ? (
              /* ── ARMS: hierarchical display grouped by section ── */
              <View style={styles.armsSections}>
                {ARMS_SECTIONS.map(section => {
                  const sectionSubTargets = allSubTargets.filter(st => st.startsWith(section.prefix));
                  if (sectionSubTargets.length === 0) return null;
                  const sectionCoveredCount = sectionSubTargets.filter(st => covered.has(st)).length;
                  const allSectionCovered = sectionCoveredCount === sectionSubTargets.length;
                  return (
                    <View key={section.label} style={styles.armsSection}>
                      <Text style={[styles.armsSectionLabel, allSectionCovered && { color }]}>
                        {allSectionCovered ? '✓' : '○'}{' '}{section.label}
                      </Text>
                      <View style={styles.tagRow}>
                        {sectionSubTargets.map(st => {
                          const isCovered = covered.has(st);
                          // Show only the suffix after the section prefix (e.g. "Long head" from "Biceps - Long head")
                          const shortLabel = st.includes(' - ') ? st.split(' - ')[1] : st;
                          return (
                            <View
                              key={st}
                              style={[
                                styles.tag,
                                isCovered
                                  ? { borderColor: color, backgroundColor: color + '18' }
                                  : styles.tagMissing,
                              ]}
                            >
                              <Text style={[styles.tagText, isCovered ? { color } : styles.tagTextMissing]}>
                                {isCovered ? '✓' : '✗'}{'  '}{shortLabel}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              /* ── ALL OTHER MUSCLE GROUPS: flat tag list ── */
              <View style={styles.tagRow}>
                {allSubTargets.map(st => {
                  const isCovered = covered.has(st);
                  return (
                    <View
                      key={st}
                      style={[
                        styles.tag,
                        isCovered
                          ? { borderColor: color, backgroundColor: color + '18' }
                          : styles.tagMissing,
                      ]}
                    >
                      <Text
                        style={[
                          styles.tagText,
                          isCovered ? { color } : styles.tagTextMissing,
                        ]}
                      >
                        {isCovered ? '✓' : '✗'}{'  '}{st}
                      </Text>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

// ─── STYLES ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.white,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.lightGray,
    gap: spacing.md,
  },
  heading: {
    fontSize: fontSize.xs,
    fontWeight: '800',
    color: colors.darkGray,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  group: {
    gap: spacing.xs,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  colorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  groupName: {
    flex: 1,
    fontSize: fontSize.sm,
    fontWeight: '700',
    color: colors.black,
    letterSpacing: 0.5,
  },
  score: {
    fontSize: fontSize.xs,
    color: colors.midGray,
    fontWeight: '600',
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  tag: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.round,
    borderWidth: 1,
  },
  tagMissing: {
    borderColor: colors.lightGray,
    backgroundColor: colors.offWhite,
  },
  tagText: {
    fontSize: fontSize.xs,
    fontWeight: '600',
  },
  tagTextMissing: {
    color: colors.midGray,
  },

  // Arms-specific hierarchy styles
  armsSections: { gap: spacing.sm },
  armsSection: { gap: 4 },
  armsSectionLabel: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.midGray,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
});
