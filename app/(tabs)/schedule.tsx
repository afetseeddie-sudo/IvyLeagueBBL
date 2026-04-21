// SCHEDULE TAB
// Shows the user's full weekly schedule once it's been set up.
// If no schedule exists, shows a button to start the setup flow.
// An "Edit Schedule" button lets them go back and change everything.

import React, { useState, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  ActivityIndicator, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '@/lib/supabase';
import { useUser } from '@/context/UserContext';
import { colors, spacing, fontSize, borderRadius } from '@/constants/theme';
import { DayOfWeek } from '@/types';
import { getByName } from '@/lib/exerciseLibrary';
import ExerciseDetailSheet, { ExerciseInfo } from '@/components/ExerciseDetailSheet';

const ALL_DAYS: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MUSCLE_COLORS: Record<string, string> = {
  Chest: '#fff0e6', Back: '#e6f0ff', Legs: '#e6ffe6',
  Arms: '#ffe6ff', Core: '#fffde6',
};

interface ScheduleRow {
  id: string;
  day_of_week: DayOfWeek;
  activity_type: string;
  is_locked: boolean;
  exercises: { id: string; name: string; muscle_group: string }[];
}

export default function ScheduleScreen() {
  const { user } = useUser();
  const [schedule, setSchedule] = useState<ScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [detailExercise, setDetailExercise] = useState<ExerciseInfo | null>(null);

  function openExerciseDetail(ex: { id: string; name: string; muscle_group: string }) {
    const lib = getByName(ex.name);
    setDetailExercise({
      name:        ex.name,
      muscleGroup: ex.muscle_group,
      subTarget:   lib?.subTarget,
      description: lib?.description,
      emphasis:    lib?.emphasis,
      equipment:   lib?.equipment,
      difficulty:  lib?.difficulty,
    });
  }

  // useFocusEffect re-runs every time the user comes back to this tab
  // so the schedule is always up to date after editing
  useFocusEffect(
    useCallback(() => {
      loadSchedule();
    }, [user])
  );

  async function loadSchedule(isRefresh = false) {
    if (!user) return;
    if (isRefresh) setRefreshing(true); else setLoading(true);
    try {
      const { data } = await supabase
        .from('schedules')
        .select('*, exercises(*)')
        .eq('user_id', user.id)
        .order('id');

      // Sort by the canonical day order
      const sorted = (data || []).sort(
        (a: any, b: any) => ALL_DAYS.indexOf(a.day_of_week) - ALL_DAYS.indexOf(b.day_of_week)
      );
      setSchedule(sorted as ScheduleRow[]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  const today = ALL_DAYS[new Date().getDay() === 0 ? 6 : new Date().getDay() - 1];
  const hasSchedule = schedule.length > 0;

  // ── NO SCHEDULE YET ────────────────────────────────────────────────────────
  if (!loading && !hasSchedule) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>
          <Text style={styles.screenTitle}>My Schedule</Text>
        </View>
        <View style={styles.emptyState}>
          <Text style={styles.emptyIcon}>📅</Text>
          <Text style={styles.emptyTitle}>No schedule yet</Text>
          <Text style={styles.emptyText}>
            Set up your 5 lifting days and build your exercise list. It only takes 2 minutes.
          </Text>
          <TouchableOpacity
            style={styles.buildButton}
            onPress={() => router.push('/schedule-setup')}
            activeOpacity={0.8}
          >
            <Text style={styles.buildButtonText}>Build My Schedule →</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ── LOADING ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>
          <Text style={styles.screenTitle}>My Schedule</Text>
        </View>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  // ── SCHEDULE VIEW ──────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.safe}>
      {/* Exercise detail sheet — opened by tapping any exercise chip */}
      <ExerciseDetailSheet
        exercise={detailExercise}
        mode="log"
        onClose={() => setDetailExercise(null)}
      />

      <View style={styles.header}>
        <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>
        <View style={styles.headerRow}>
          <Text style={styles.screenTitle}>My Schedule</Text>
          <TouchableOpacity
            style={styles.editButton}
            onPress={() => router.push('/schedule-setup?edit=true')}
            activeOpacity={0.7}
          >
            <Text style={styles.editButtonText}>Edit</Text>
          </TouchableOpacity>
        </View>
        {user && <Text style={styles.greeting}>Hey, {user.name}!</Text>}
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadSchedule(true)} />}
      >
        {schedule.map((day) => {
          const isToday = day.day_of_week === today;
          const isLift = day.activity_type === 'lift';
          const isRest = day.activity_type === 'rest';

          return (
            <View
              key={day.id}
              style={[styles.dayCard, isToday && styles.dayCardToday]}
            >
              <View style={styles.dayCardHeader}>
                <View style={styles.dayCardLeft}>
                  <Text style={[styles.dayName, isToday && styles.dayNameToday]}>
                    {day.day_of_week}
                  </Text>
                  {isToday && <View style={styles.todayDot} />}
                </View>
                <View style={[
                  styles.activityBadge,
                  isLift && styles.liftBadge,
                  isRest && styles.restBadge,
                ]}>
                  <Text style={styles.activityBadgeText}>
                    {isLift ? '🏋️ Lifting' : '😌 Rest'}
                  </Text>
                </View>
              </View>

              {isLift && day.exercises.length > 0 && (
                <View style={styles.exerciseList}>
                  {day.exercises.map((ex, i) => (
                    <TouchableOpacity
                      key={ex.id + '-' + i}
                      style={[styles.exerciseChip, { backgroundColor: MUSCLE_COLORS[ex.muscle_group] || colors.offWhite }]}
                      onPress={() => openExerciseDetail(ex)}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.exerciseName}>{ex.name}</Text>
                      <Text style={styles.exerciseMuscle}>{ex.muscle_group} ›</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {isRest && (
                <Text style={styles.restText}>Recovery day. Rest up and recharge.</Text>
              )}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.offWhite },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    backgroundColor: colors.white, paddingHorizontal: spacing.lg,
    paddingTop: spacing.md, paddingBottom: spacing.lg,
    borderBottomWidth: 1, borderBottomColor: colors.lightGray,
  },
  appLabel: {
    fontSize: fontSize.xs, fontWeight: '700', color: colors.midGray,
    letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 4,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  screenTitle: { fontSize: fontSize.xxl, fontWeight: '800', color: colors.primary },
  greeting: { fontSize: fontSize.sm, color: colors.darkGray, marginTop: 4 },
  editButton: {
    borderWidth: 1, borderColor: colors.primary, borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
  },
  editButtonText: { fontSize: fontSize.sm, fontWeight: '700', color: colors.primary },
  body: { padding: spacing.md, gap: spacing.sm, paddingBottom: 40 },

  // Empty state
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  emptyIcon: { fontSize: 64, marginBottom: spacing.lg },
  emptyTitle: { fontSize: fontSize.xl, fontWeight: '800', color: colors.primary, marginBottom: spacing.sm },
  emptyText: { fontSize: fontSize.md, color: colors.darkGray, textAlign: 'center', lineHeight: 24, marginBottom: spacing.xl },
  buildButton: {
    backgroundColor: colors.primary, borderRadius: borderRadius.md,
    paddingVertical: 15, paddingHorizontal: spacing.xl, alignItems: 'center',
  },
  buildButtonText: { color: colors.white, fontSize: fontSize.md, fontWeight: '700' },

  // Day cards
  dayCard: {
    backgroundColor: colors.white, borderRadius: borderRadius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.sm,
  },
  dayCardToday: { borderColor: colors.primary, borderWidth: 2 },
  dayCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dayCardLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dayName: { fontSize: fontSize.lg, fontWeight: '700', color: colors.black },
  dayNameToday: { color: colors.primary },
  todayDot: {
    width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary,
  },
  activityBadge: {
    paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: borderRadius.round,
  },
  liftBadge: { backgroundColor: colors.lightGreen },
  restBadge: { backgroundColor: colors.lightGray },
  activityBadgeText: { fontSize: fontSize.xs, fontWeight: '700' },
  exerciseList: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  exerciseChip: { paddingHorizontal: spacing.sm, paddingVertical: 5, borderRadius: borderRadius.sm },
  exerciseName: { fontSize: fontSize.sm, fontWeight: '600', color: colors.black },
  exerciseMuscle: { fontSize: 10, color: colors.darkGray },
  restText: { fontSize: fontSize.sm, color: colors.midGray, fontStyle: 'italic' },
});
