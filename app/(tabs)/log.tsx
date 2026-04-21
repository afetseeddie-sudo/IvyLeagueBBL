// LOG TAB — Today's Workout
//
// What this screen does:
// 1. Looks up today's day of the week and finds the matching schedule entry
// 2. For lifting days: shows each exercise with set logging (weight + reps)
//    and pre-fills the last session's values from Supabase
// 3. For rest days: shows a rest message
// 4. Skip button (max 1 per week) and Swap buttons (max 1 per week)
// 5. "Add Extra Activity" button always visible (Pilates, Barre, Yoga, Other)
// 6. "Save Workout" saves everything to Supabase and updates the streak

import React, { useState, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  ActivityIndicator, TextInput, Alert, Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '@/lib/supabase';
import { useUser } from '@/context/UserContext';
import { colors, spacing, fontSize, borderRadius } from '@/constants/theme';
import { DayOfWeek } from '@/types';
import { getByName } from '@/lib/exerciseLibrary';
import { getProgressiveSuggestion } from '@/lib/anthropic';
import { registerForPushNotifications, savePushToken, notifyWorkoutComplete } from '@/lib/notifications';
import ExerciseDetailSheet, { ExerciseInfo } from '@/components/ExerciseDetailSheet';
import ExerciseSearchPicker from '@/components/ExerciseSearchPicker';

const DAYS: DayOfWeek[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ADDON_OPTIONS = ['Pilates', 'Barre', 'Yoga', 'Other'];

interface WorkoutSet { weight: string; reps: string; }
interface ExerciseLog {
  exerciseId: string | null;   // null for exercises added ad-hoc (not from schedule)
  name: string;
  subTarget?: string;
  sets: WorkoutSet[];
  progressiveTip?: string;     // AI overload suggestion fetched from last session
}

function todayStr() {
  return new Date().toISOString().split('T')[0]; // "YYYY-MM-DD"
}
function weekStart() {
  const d = new Date();
  const day = d.getDay(); // 0=Sun
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday
  const monday = new Date(d.setDate(diff));
  return monday.toISOString().split('T')[0];
}

export default function LogScreen() {
  const { user } = useUser();

  // Schedule for today
  const [todaySchedule, setTodaySchedule] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Exercise logs (for lifting days)
  const [exerciseLogs, setExerciseLogs] = useState<ExerciseLog[]>([]);

  // Running / HIIT swap state
  const [displayActivityType, setDisplayActivityType] = useState<string>('');
  const [duration, setDuration] = useState('');
  const [notes, setNotes] = useState('');

  // Weekly skip / swap usage
  const [weekSkipUsed, setWeekSkipUsed] = useState(false);
  const [weekSwapUsed, setWeekSwapUsed] = useState(false);

  // Whether today is already logged
  const [alreadyLogged, setAlreadyLogged] = useState(false);

  // Add extra activity modal
  const [addonVisible, setAddonVisible] = useState(false);
  const [addonType, setAddonType] = useState('Pilates');
  const [addonCustom, setAddonCustom] = useState('');
  const [addonDuration, setAddonDuration] = useState('');
  const [addonNotes, setAddonNotes] = useState('');

  const [saving, setSaving] = useState(false);

  // Exercise detail modal
  const [detailExercise, setDetailExercise] = useState<ExerciseInfo | null>(null);
  // Exercise search picker (for adding extra exercises on the fly)
  const [showPicker, setShowPicker] = useState(false);

  useFocusEffect(useCallback(() => {
    loadTodayData();
    // Register / refresh push token on every focus so it's always current
    if (user) {
      registerForPushNotifications().then(token => {
        if (token) savePushToken(user.id, token);
      });
    }
  }, [user]));

  async function loadTodayData() {
    if (!user) return;
    setLoading(true);
    try {
      const todayDay = DAYS[new Date().getDay()];

      // Get today's schedule entry + exercises
      const { data: sched } = await supabase
        .from('schedules')
        .select('*, exercises(*)')
        .eq('user_id', user.id)
        .eq('day_of_week', todayDay)
        .maybeSingle();

      setTodaySchedule(sched);
      setDisplayActivityType(sched?.activity_type || 'rest');

      // Check if already logged today
      const { data: existingLog } = await supabase
        .from('workout_logs')
        .select('id')
        .eq('user_id', user.id)
        .eq('date', todayStr())
        .maybeSingle();
      setAlreadyLogged(!!existingLog);

      // Check weekly skip/swap usage
      const { data: weekLogs } = await supabase
        .from('workout_logs')
        .select('is_skip, is_swap')
        .eq('user_id', user.id)
        .gte('date', weekStart());
      setWeekSkipUsed(!!(weekLogs || []).find((l: any) => l.is_skip));
      setWeekSwapUsed(!!(weekLogs || []).find((l: any) => l.is_swap));

      // Build exercise logs pre-filled with last session data
      if (sched?.activity_type === 'lift' && sched.exercises?.length) {
        const logs: ExerciseLog[] = [];
        for (const ex of sched.exercises) {
          // Find last log for this exercise
          const { data: lastLog } = await supabase
            .from('workout_logs')
            .select('sets')
            .eq('user_id', user.id)
            .eq('exercise_id', ex.id)
            .not('sets', 'is', null)
            .order('date', { ascending: false })
            .limit(1)
            .maybeSingle();

          let prefillSets: WorkoutSet[] = [{ weight: '', reps: '' }];
          let progressiveTip: string | undefined;
          if (lastLog?.sets && Array.isArray(lastLog.sets)) {
            prefillSets = lastLog.sets.map((s: any) => ({
              weight: String(s.weight || ''),
              reps: String(s.reps || ''),
            }));
            // Generate progressive overload tip from last session's top set
            const topSet = lastLog.sets[0];
            if (topSet?.weight && topSet?.reps) {
              try {
                progressiveTip = await getProgressiveSuggestion(
                  ex.name,
                  topSet.weight,
                  topSet.reps,
                );
              } catch { /* fail silently — tip is optional */ }
            }
          }
          logs.push({
            exerciseId: ex.id,
            name: ex.name,
            subTarget: ex.sub_target ?? getByName(ex.name)?.subTarget,
            sets: prefillSets,
            progressiveTip,
          });
        }
        setExerciseLogs(logs);
      }
    } finally {
      setLoading(false);
    }
  }

  // ── SET HELPERS ─────────────────────────────────────────────────────────────

  function updateSet(exIdx: number, setIdx: number, field: 'weight' | 'reps', value: string) {
    const updated = exerciseLogs.map((ex, ei) => {
      if (ei !== exIdx) return ex;
      return {
        ...ex,
        sets: ex.sets.map((s, si) => si === setIdx ? { ...s, [field]: value } : s),
      };
    });
    setExerciseLogs(updated);
  }

  function addSet(exIdx: number) {
    const updated = exerciseLogs.map((ex, ei) => {
      if (ei !== exIdx) return ex;
      const last = ex.sets[ex.sets.length - 1];
      return { ...ex, sets: [...ex.sets, { weight: last?.weight || '', reps: last?.reps || '' }] };
    });
    setExerciseLogs(updated);
  }

  function removeSet(exIdx: number, setIdx: number) {
    const updated = exerciseLogs.map((ex, ei) => {
      if (ei !== exIdx) return ex;
      if (ex.sets.length <= 1) return ex; // Keep at least 1 set
      return { ...ex, sets: ex.sets.filter((_, si) => si !== setIdx) };
    });
    setExerciseLogs(updated);
  }

  // ── SAVE HANDLERS ───────────────────────────────────────────────────────────

  async function saveWorkout(isSkip = false, isSwap = false) {
    if (!user || !todaySchedule) return;
    setSaving(true);
    try {
      const actType = isSkip ? 'skip' : isSwap ? displayActivityType : displayActivityType;

      if (isSkip) {
        await supabase.from('workout_logs').insert([{
          user_id: user.id, date: todayStr(),
          activity_type: 'skip', log_type: 'skip',
          is_skip: true, is_swap: false,
        }]);
      } else if (displayActivityType === 'lift' && !isSwap) {
        // Save one log row per exercise
        for (const ex of exerciseLogs) {
          const sets = ex.sets
            .filter(s => s.weight !== '' || s.reps !== '')
            .map(s => ({ weight: parseFloat(s.weight) || 0, reps: parseInt(s.reps) || 0 }));
          if (sets.length === 0) continue;
          await supabase.from('workout_logs').insert([{
            user_id: user.id, date: todayStr(),
            exercise_id: ex.exerciseId || null,
            sets, activity_type: 'lift', log_type: 'lift',
            is_skip: false, is_swap: isSwap,
          }]);
        }
      } else {
        // Run / HIIT / swap
        await supabase.from('workout_logs').insert([{
          user_id: user.id, date: todayStr(),
          activity_type: actType, log_type: isSwap ? 'swap' : actType,
          duration_minutes: duration ? parseInt(duration) : null,
          notes: notes || null, is_skip: false, is_swap: isSwap,
        }]);
      }

      // Update streak
      await updateStreak();
      setAlreadyLogged(true);
      // Notify other users (fire-and-forget — never blocks the save)
      if (!isSkip && user) notifyWorkoutComplete(user.id, user.name);
      Alert.alert('Workout saved! 💪', isSkip ? 'Skipped — streak preserved.' : 'Great work today!');
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  }

  async function saveAddon() {
    if (!user) return;
    const actName = addonType === 'Other' ? addonCustom.trim() : addonType;
    if (!actName) { Alert.alert('Please enter an activity name.'); return; }
    try {
      await supabase.from('workout_logs').insert([{
        user_id: user.id, date: todayStr(),
        activity_type: actName, log_type: 'addon',
        duration_minutes: addonDuration ? parseInt(addonDuration) : null,
        notes: addonNotes || null, is_skip: false, is_swap: false,
      }]);
      setAddonVisible(false);
      setAddonDuration(''); setAddonNotes(''); setAddonType('Pilates'); setAddonCustom('');
      Alert.alert('Activity logged! ✓');
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  }

  async function updateStreak() {
    if (!user) return;
    const { data: streak } = await supabase
      .from('streaks')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().split('T')[0];

    if (streak) {
      const consecutive = streak.last_workout_date === yesterdayStr || streak.last_workout_date === todayStr();
      await supabase.from('streaks').update({
        current_streak: consecutive ? streak.current_streak + 1 : 1,
        last_workout_date: todayStr(),
      }).eq('user_id', user.id);
    } else {
      await supabase.from('streaks').insert([{
        user_id: user.id, current_streak: 1, last_workout_date: todayStr(),
      }]);
    }
  }

  // ── RENDER ──────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>
          <Text style={styles.screenTitle}>Today's Log</Text>
        </View>
        <View style={styles.centered}><ActivityIndicator size="large" color={colors.primary} /></View>
      </SafeAreaView>
    );
  }

  const isLift = displayActivityType === 'lift';
  const isRest = displayActivityType === 'rest';
  const isRun = displayActivityType === 'run';
  const isHiit = displayActivityType === 'hiit';
  const todayDay = DAYS[new Date().getDay()];

  return (
    <SafeAreaView style={styles.safe}>
      {/* Exercise detail sheet — opened by tapping ℹ on any exercise card */}
      <ExerciseDetailSheet
        exercise={detailExercise}
        mode="log"
        onClose={() => setDetailExercise(null)}
      />

      <View style={styles.header}>
        <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>
        <View style={styles.headerRow}>
          <Text style={styles.screenTitle}>Today's Log</Text>
          <View style={styles.dateBadge}>
            <Text style={styles.dateText}>{todayDay}</Text>
          </View>
        </View>
        {user && <Text style={styles.greeting}>Hey, {user.name}!</Text>}
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">

        {alreadyLogged && (
          <View style={styles.doneBox}>
            <Text style={styles.doneText}>✓ Today's workout is logged!</Text>
          </View>
        )}

        {/* ── NO SCHEDULE ──────────────────────────────────────────────────── */}
        {!todaySchedule && (
          <View style={styles.noScheduleBox}>
            <Text style={styles.noScheduleText}>
              You don't have a schedule yet. Go to the Schedule tab to set one up.
            </Text>
          </View>
        )}

        {/* ── REST DAY ─────────────────────────────────────────────────────── */}
        {isRest && (
          <View style={styles.restBox}>
            <Text style={styles.restIcon}>😌</Text>
            <Text style={styles.restTitle}>Rest Day</Text>
            <Text style={styles.restSubtitle}>Today is scheduled as a rest day. Recover well!</Text>
          </View>
        )}

        {/* ── SWAP BUTTONS (for lifting days) ──────────────────────────────── */}
        {todaySchedule?.activity_type === 'lift' && !alreadyLogged && (
          <View style={styles.swapRow}>
            <TouchableOpacity
              style={[styles.swapBtn, (weekSwapUsed || displayActivityType === 'run') && styles.swapBtnUsed]}
              onPress={() => {
                if (weekSwapUsed) { Alert.alert('Already used', 'You\'ve used your 1 swap for this week.'); return; }
                setDisplayActivityType(displayActivityType === 'run' ? 'lift' : 'run');
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.swapBtnText}>
                {displayActivityType === 'run' ? '↩ Back to Lifting' : '🔄 Swap → Running'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.swapBtn, (weekSwapUsed || displayActivityType === 'hiit') && styles.swapBtnUsed]}
              onPress={() => {
                if (weekSwapUsed) { Alert.alert('Already used', 'You\'ve used your 1 swap for this week.'); return; }
                setDisplayActivityType(displayActivityType === 'hiit' ? 'lift' : 'hiit');
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.swapBtnText}>
                {displayActivityType === 'hiit' ? '↩ Back to Lifting' : '🔄 Swap → HIIT'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── LIFTING DAY ─────────────────────────────────────────────────── */}
        {isLift && exerciseLogs.map((ex, exIdx) => (
          <View key={(ex.exerciseId ?? ex.name) + '-' + exIdx} style={styles.exerciseCard}>
            {/* Exercise name + sub-target + info button */}
            <View style={styles.exerciseCardHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.exerciseName}>{ex.name}</Text>
                {ex.subTarget && (
                  <Text style={styles.exerciseSubTarget}>{ex.subTarget}</Text>
                )}
              </View>
              <TouchableOpacity
                style={styles.infoBtn}
                onPress={() => {
                  const lib = getByName(ex.name);
                  setDetailExercise({
                    name:        ex.name,
                    muscleGroup: lib?.muscleGroup ?? '',
                    subTarget:   ex.subTarget ?? lib?.subTarget,
                    description: lib?.description,
                    emphasis:    lib?.emphasis,
                    equipment:   lib?.equipment,
                    difficulty:  lib?.difficulty,
                  });
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.infoBtnText}>ℹ</Text>
              </TouchableOpacity>
            </View>

            {/* Progressive overload tip from last session */}
            {ex.progressiveTip && (
              <View style={styles.progressiveTipBanner}>
                <Text style={styles.progressiveTipText}>⚡ {ex.progressiveTip}</Text>
              </View>
            )}

            <View style={styles.setHeader}>
              <Text style={styles.setHeaderText}>Set</Text>
              <Text style={styles.setHeaderText}>Weight (lbs)</Text>
              <Text style={styles.setHeaderText}>Reps</Text>
              <Text style={styles.setHeaderText}> </Text>
            </View>

            {ex.sets.map((set, setIdx) => (
              <View key={setIdx} style={styles.setRow}>
                <Text style={styles.setNumber}>{setIdx + 1}</Text>
                <TextInput
                  style={styles.setInput}
                  placeholder="0"
                  placeholderTextColor={colors.midGray}
                  keyboardType="decimal-pad"
                  value={set.weight}
                  onChangeText={v => updateSet(exIdx, setIdx, 'weight', v)}
                />
                <TextInput
                  style={styles.setInput}
                  placeholder="0"
                  placeholderTextColor={colors.midGray}
                  keyboardType="number-pad"
                  value={set.reps}
                  onChangeText={v => updateSet(exIdx, setIdx, 'reps', v)}
                />
                <TouchableOpacity onPress={() => removeSet(exIdx, setIdx)}>
                  <Text style={styles.removeSet}>✕</Text>
                </TouchableOpacity>
              </View>
            ))}

            <TouchableOpacity style={styles.addSetBtn} onPress={() => addSet(exIdx)} activeOpacity={0.7}>
              <Text style={styles.addSetText}>+ Add Set</Text>
            </TouchableOpacity>
          </View>
        ))}

        {/* Add extra exercise button (only on lift days, before saving) */}
        {isLift && !alreadyLogged && (
          <>
            <TouchableOpacity
              style={styles.addExtraBtn}
              onPress={() => setShowPicker(true)}
              activeOpacity={0.8}
            >
              <Text style={styles.addExtraBtnText}>+ Add Extra Exercise</Text>
            </TouchableOpacity>

            <ExerciseSearchPicker
              visible={showPicker}
              addedExerciseNames={exerciseLogs.map(e => e.name)}
              onAdd={(ex) => {
                const lib = getByName(ex.name);
                const newLog: ExerciseLog = {
                  exerciseId: null,
                  name: ex.name,
                  subTarget: ex.subTarget ?? lib?.subTarget,
                  sets: [{ weight: '', reps: '' }],
                };
                setExerciseLogs(prev => [...prev, newLog]);
                setShowPicker(false);
              }}
              onClose={() => setShowPicker(false)}
            />
          </>
        )}

        {/* ── RUN / HIIT / SWAP DAY ───────────────────────────────────────── */}
        {(isRun || isHiit) && (
          <View style={styles.cardioCard}>
            <Text style={styles.cardioTitle}>{isRun ? '🏃 Running' : '⚡ HIIT'}</Text>
            <Text style={styles.inputLabel}>Duration (minutes)</Text>
            <TextInput
              style={styles.cardioInput}
              placeholder="e.g. 30"
              placeholderTextColor={colors.midGray}
              keyboardType="number-pad"
              value={duration}
              onChangeText={setDuration}
            />
            <Text style={styles.inputLabel}>Notes (optional)</Text>
            <TextInput
              style={[styles.cardioInput, styles.notesInput]}
              placeholder="How did it go?"
              placeholderTextColor={colors.midGray}
              value={notes}
              onChangeText={setNotes}
              multiline
            />
          </View>
        )}

        {/* ── ACTION BUTTONS ──────────────────────────────────────────────── */}
        {todaySchedule && !alreadyLogged && (
          <View style={styles.actionsBlock}>
            {/* Skip button */}
            {todaySchedule.activity_type === 'lift' && (
              <TouchableOpacity
                style={[styles.skipBtn, weekSkipUsed && styles.skipBtnUsed]}
                onPress={() => {
                  if (weekSkipUsed) { Alert.alert('Already used', 'You\'ve used your 1 skip for this week.'); return; }
                  Alert.alert('Skip today?', 'Your streak is preserved and this day counts as done.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Skip', onPress: () => saveWorkout(true, false) },
                  ]);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.skipBtnText}>
                  {weekSkipUsed ? 'Skip used this week' : 'Skip Today (streak safe)'}
                </Text>
              </TouchableOpacity>
            )}

            {/* Main save button */}
            <TouchableOpacity
              style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
              onPress={() => saveWorkout(false, displayActivityType !== todaySchedule.activity_type)}
              disabled={saving}
              activeOpacity={0.8}
            >
              {saving
                ? <ActivityIndicator color={colors.white} />
                : <Text style={styles.saveBtnText}>Save Workout ✓</Text>
              }
            </TouchableOpacity>
          </View>
        )}

        {/* ── ADD EXTRA ACTIVITY (always visible) ─────────────────────────── */}
        <TouchableOpacity
          style={styles.addonBtn}
          onPress={() => setAddonVisible(true)}
          activeOpacity={0.8}
        >
          <Text style={styles.addonBtnText}>+ Add Extra Activity</Text>
          <Text style={styles.addonBtnSub}>Pilates · Barre · Yoga · Other</Text>
        </TouchableOpacity>

      </ScrollView>

      {/* ── ADD EXTRA ACTIVITY MODAL ──────────────────────────────────────── */}
      <Modal visible={addonVisible} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Add Extra Activity</Text>
            <TouchableOpacity onPress={() => setAddonVisible(false)}>
              <Text style={styles.modalClose}>✕</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.inputLabel}>Activity type</Text>
            <View style={styles.addonOptions}>
              {ADDON_OPTIONS.map(opt => (
                <TouchableOpacity
                  key={opt}
                  style={[styles.addonOption, addonType === opt && styles.addonOptionSelected]}
                  onPress={() => setAddonType(opt)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.addonOptionText, addonType === opt && styles.addonOptionTextSelected]}>
                    {opt}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {addonType === 'Other' && (
              <>
                <Text style={styles.inputLabel}>Activity name</Text>
                <TextInput
                  style={styles.cardioInput}
                  placeholder="e.g. Swimming"
                  placeholderTextColor={colors.midGray}
                  value={addonCustom}
                  onChangeText={setAddonCustom}
                />
              </>
            )}

            <Text style={styles.inputLabel}>Duration (minutes)</Text>
            <TextInput
              style={styles.cardioInput}
              placeholder="e.g. 45"
              placeholderTextColor={colors.midGray}
              keyboardType="number-pad"
              value={addonDuration}
              onChangeText={setAddonDuration}
            />

            <Text style={styles.inputLabel}>Notes (optional)</Text>
            <TextInput
              style={[styles.cardioInput, styles.notesInput]}
              placeholder="How was it?"
              placeholderTextColor={colors.midGray}
              value={addonNotes}
              onChangeText={setAddonNotes}
              multiline
            />

            <TouchableOpacity style={styles.saveBtn} onPress={saveAddon} activeOpacity={0.8}>
              <Text style={styles.saveBtnText}>Save Activity ✓</Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>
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
  dateBadge: {
    backgroundColor: colors.primary, paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs, borderRadius: borderRadius.round,
  },
  dateText: { color: colors.white, fontWeight: '700', fontSize: fontSize.sm },
  body: { padding: spacing.md, gap: spacing.md, paddingBottom: 60 },

  doneBox: {
    backgroundColor: colors.lightGreen, borderRadius: borderRadius.md,
    padding: spacing.md, alignItems: 'center',
  },
  doneText: { fontSize: fontSize.md, fontWeight: '700', color: colors.green },

  noScheduleBox: {
    backgroundColor: colors.white, borderRadius: borderRadius.md, padding: spacing.lg,
    borderWidth: 1, borderColor: colors.lightGray,
  },
  noScheduleText: { fontSize: fontSize.md, color: colors.darkGray, textAlign: 'center', lineHeight: 22 },

  restBox: { alignItems: 'center', padding: spacing.xl },
  restIcon: { fontSize: 56, marginBottom: spacing.md },
  restTitle: { fontSize: fontSize.xl, fontWeight: '800', color: colors.primary, marginBottom: spacing.sm },
  restSubtitle: { fontSize: fontSize.md, color: colors.darkGray, textAlign: 'center' },

  swapRow: { flexDirection: 'row', gap: spacing.sm },
  swapBtn: {
    flex: 1, backgroundColor: colors.white, borderRadius: borderRadius.md, padding: spacing.sm,
    borderWidth: 1, borderColor: colors.lightGray, alignItems: 'center',
  },
  swapBtnUsed: { opacity: 0.4 },
  swapBtnText: { fontSize: fontSize.xs, fontWeight: '600', color: colors.darkGray, textAlign: 'center' },

  exerciseCard: {
    backgroundColor: colors.white, borderRadius: borderRadius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.sm,
  },
  exerciseCardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  exerciseName: { fontSize: fontSize.lg, fontWeight: '700', color: colors.primary },
  exerciseSubTarget: { fontSize: fontSize.xs, color: colors.darkGray, marginTop: 2, fontWeight: '500' },
  infoBtn: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: colors.offWhite, borderWidth: 1, borderColor: colors.lightGray,
    alignItems: 'center', justifyContent: 'center',
  },
  infoBtnText: { fontSize: 14, color: colors.highlight, fontWeight: '700' },
  setHeader: { flexDirection: 'row', gap: spacing.sm },
  setHeaderText: { flex: 1, fontSize: fontSize.xs, color: colors.midGray, fontWeight: '600', textTransform: 'uppercase' },
  setRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  setNumber: { width: 24, fontSize: fontSize.sm, fontWeight: '700', color: colors.darkGray },
  setInput: {
    flex: 1, borderWidth: 1, borderColor: colors.lightGray, borderRadius: borderRadius.sm,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.sm,
    fontSize: fontSize.md, color: colors.black, backgroundColor: colors.offWhite,
    textAlign: 'center',
  },
  removeSet: { fontSize: fontSize.sm, color: colors.midGray, padding: spacing.xs },
  addSetBtn: {
    borderWidth: 1, borderColor: colors.lightGray, borderRadius: borderRadius.sm,
    paddingVertical: spacing.sm, alignItems: 'center', borderStyle: 'dashed',
  },
  addExtraBtn: {
    borderWidth: 1.5, borderColor: colors.highlight, borderRadius: borderRadius.md,
    paddingVertical: 12, alignItems: 'center', borderStyle: 'dashed',
    backgroundColor: colors.white,
  },
  addExtraBtnText: { color: colors.highlight, fontWeight: '700', fontSize: fontSize.sm },
  addSetText: { fontSize: fontSize.sm, color: colors.highlight, fontWeight: '600' },

  progressiveTipBanner: {
    backgroundColor: '#FFF7ED',
    borderRadius: borderRadius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  progressiveTipText: {
    fontSize: fontSize.xs,
    color: '#92400E',
    fontWeight: '600',
    lineHeight: 17,
  },

  cardioCard: {
    backgroundColor: colors.white, borderRadius: borderRadius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.sm,
  },
  cardioTitle: { fontSize: fontSize.xl, fontWeight: '700', color: colors.primary, marginBottom: spacing.xs },
  inputLabel: { fontSize: fontSize.sm, fontWeight: '600', color: colors.darkGray },
  cardioInput: {
    borderWidth: 1, borderColor: colors.lightGray, borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    fontSize: fontSize.md, color: colors.black, backgroundColor: colors.offWhite,
  },
  notesInput: { minHeight: 80, textAlignVertical: 'top' },

  actionsBlock: { gap: spacing.sm },
  skipBtn: {
    borderWidth: 1, borderColor: colors.midGray, borderRadius: borderRadius.md,
    paddingVertical: 13, alignItems: 'center',
  },
  skipBtnUsed: { opacity: 0.4 },
  skipBtnText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.darkGray },
  saveBtn: {
    backgroundColor: colors.primary, borderRadius: borderRadius.md,
    paddingVertical: 15, alignItems: 'center',
  },
  saveBtnDisabled: { opacity: 0.5 },
  saveBtnText: { color: colors.white, fontSize: fontSize.md, fontWeight: '700' },

  addonBtn: {
    borderWidth: 1.5, borderColor: colors.highlight, borderRadius: borderRadius.md,
    paddingVertical: 13, alignItems: 'center', gap: 2, backgroundColor: colors.white,
  },
  addonBtnText: { fontSize: fontSize.md, fontWeight: '700', color: colors.highlight },
  addonBtnSub: { fontSize: fontSize.xs, color: colors.midGray },

  // Modal
  modalSafe: { flex: 1, backgroundColor: colors.white },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.lightGray,
  },
  modalTitle: { fontSize: fontSize.xl, fontWeight: '800', color: colors.primary },
  modalClose: { fontSize: fontSize.xl, color: colors.darkGray },
  modalBody: { padding: spacing.lg, gap: spacing.md, paddingBottom: 60 },
  addonOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  addonOption: {
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderRadius: borderRadius.round, borderWidth: 1, borderColor: colors.lightGray,
    backgroundColor: colors.offWhite,
  },
  addonOptionSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  addonOptionText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.darkGray },
  addonOptionTextSelected: { color: colors.white },
});
