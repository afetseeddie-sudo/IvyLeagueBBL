// SCHEDULE SETUP SCREEN
// A 3-step flow to build the user's weekly lifting schedule.
//
// ── Step 1 ── Pick lifting days + describe equipment.
//             Tap "Next" to get an AI-generated split suggestion.
//             Accept the suggestion or start from scratch.
//
// ── Step 2 ── For each lifting day, add exercises.
//             The screen has three fixed zones:
//               TOP:    AI tip banner (conditional) + red/amber/green feedback banner
//               MIDDLE: scrollable exercise list + coverage summary
//               BOTTOM: permanent search bar + AI gap suggestions + Done button
//
//             Tapping the search bar opens a search OVERLAY that slides over
//             the middle zone only — the header, banners, and Done button remain
//             visible. Tapping an exercise in the overlay adds it and closes the
//             overlay automatically. The X button always closes the overlay.
//
// ── Step 3 ── Review the full week, then save.
//
// Back navigation:
//   Step 2, day 0  → ← Back returns to Step 1
//   Step 2, day 1+ → ← Back returns to previous day
//   Step 3         → ← Back returns to last day of Step 2

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  TextInput, Alert, ActivityIndicator, Modal,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useUser } from '@/context/UserContext';
import { colors, spacing, fontSize, borderRadius } from '@/constants/theme';
import { DayOfWeek, MuscleGroup, SUB_TARGETS } from '@/types';
import {
  EXERCISE_LIBRARY,
  LibraryExercise,
  getByName,
  getSuggestionsForSubTarget,
} from '@/lib/exerciseLibrary';
import {
  getSmartScheduleSplit,
  getSmartBuildingTip,
  getCoverageGapText,
  getAISearchSuggestions,
  AISearchResult,
  AISplitDay,
} from '@/lib/anthropic';
import CoverageSummary from '@/components/CoverageSummary';
import ExerciseDetailSheet, { ExerciseInfo } from '@/components/ExerciseDetailSheet';

// ─── CONSTANTS ────────────────────────────────────────────────────────────────

const ALL_DAYS: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MUSCLE_GROUPS_LIST: MuscleGroup[] = ['Chest', 'Back', 'Arms', 'Shoulders', 'Core', 'Legs'];

const TIP_DISPLAY_MS = 6000;
const MIN_EXERCISES  = 4;
const AI_DEBOUNCE_MS = 800;

// ─── TYPES ────────────────────────────────────────────────────────────────────

interface ExerciseEntry {
  name: string;
  muscleGroup: MuscleGroup;
  subTarget?: string;
}

interface GapPopup {
  text: string;
  subTarget: string;
  muscleGroup: MuscleGroup;
  suggestions: LibraryExercise[];
}

type SetupStep = 'pick-days' | 'add-exercises' | 'review';

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export default function ScheduleSetupScreen() {
  const { user } = useUser();
  const params = useLocalSearchParams<{ edit?: string }>();
  const isEditing = params.edit === 'true';

  // ── Navigation ──────────────────────────────────────────────────────────────
  const [step,    setStep]    = useState<SetupStep>('pick-days');
  const [loading, setLoading] = useState(isEditing);
  const [saving,  setSaving]  = useState(false);

  // ── Step 1 — Day picker + equipment ─────────────────────────────────────────
  const [selectedDays,   setSelectedDays]   = useState<DayOfWeek[]>([]);
  const [equipment,      setEquipment]      = useState('');
  const [aiSplitLoading, setAiSplitLoading] = useState(false);
  const [aiSuggestion,   setAiSuggestion]   = useState<Record<string, AISplitDay> | null>(null);
  const [modalSplit,     setModalSplit]     = useState<Record<string, ExerciseEntry[]>>({});
  const [showAiModal,    setShowAiModal]    = useState(false);

  // ── Step 2 — Exercise builder ────────────────────────────────────────────────
  const [currentDayIndex, setCurrentDayIndex] = useState(0);
  const [exercises,       setExercises]       = useState<Record<string, ExerciseEntry[]>>({});

  // Search overlay state
  const [showSearch,          setShowSearch]          = useState(false);
  const [searchQuery,         setSearchQuery]         = useState('');
  const [searchMuscleFilters, setSearchMuscleFilters] = useState<Set<MuscleGroup>>(new Set());
  const [searchArmsSubFilter, setSearchArmsSubFilter] = useState<string | null>(null);
  const [detailExercise,      setDetailExercise]      = useState<ExerciseInfo | null>(null);
  const [customAddMuscle,     setCustomAddMuscle]     = useState<MuscleGroup>('Chest');
  const [searchAiResults,     setSearchAiResults]     = useState<AISearchResult[] | null>(null);
  const [searchAiLoading,     setSearchAiLoading]     = useState(false);
  const searchAiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Smart tip banner
  const [smartTip,        setSmartTip]        = useState<string | null>(null);
  const tipTimerRef    = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tipFetchingRef = useRef(false);

  // Gap detection popup
  const [gapPopup,  setGapPopup]  = useState<GapPopup | null>(null);
  const [gapLoading, setGapLoading] = useState(false);
  const shownGapsRef = useRef(new Set<string>());

  // ── Edit mode loader ─────────────────────────────────────────────────────────

  useEffect(() => {
    if (isEditing && user) loadExistingSchedule();
  }, [isEditing, user]);

  useEffect(() => {
    return () => {
      if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
      if (searchAiTimerRef.current) clearTimeout(searchAiTimerRef.current);
    };
  }, []);

  async function loadExistingSchedule() {
    try {
      const { data: schedules } = await supabase
        .from('schedules')
        .select('*, exercises(*)')
        .eq('user_id', user!.id);

      if (!schedules) return;

      const liftDays = schedules
        .filter((s: any) => s.activity_type === 'lift')
        .map((s: any) => s.day_of_week as DayOfWeek);

      const exMap: Record<string, ExerciseEntry[]> = {};
      for (const s of schedules) {
        if (s.activity_type === 'lift' && s.exercises?.length) {
          exMap[s.day_of_week] = s.exercises.map((e: any) => ({
            name: e.name,
            muscleGroup: e.muscle_group as MuscleGroup,
            subTarget: e.sub_target ?? undefined,
          }));
        }
      }

      setSelectedDays(liftDays);
      setExercises(exMap);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  // ── Derived values for Step 2 ────────────────────────────────────────────────

  const currentDay          = selectedDays[currentDayIndex] ?? 'Mon';
  const currentDayExercises = exercises[currentDay] ?? [];
  const exerciseCount       = currentDayExercises.length;
  const estimatedMinutes    = Math.round(exerciseCount * 6.5);
  const canProceed          = exerciseCount >= MIN_EXERCISES;
  const currentFocusLabel   = aiSuggestion?.[currentDay]?.focusLabel ?? null;

  function getFeedback(): { bgColor: string; textColor: string; text: string } | null {
    if (exerciseCount === 0) return null;
    if (exerciseCount < MIN_EXERCISES) {
      const needed = MIN_EXERCISES - exerciseCount;
      return {
        bgColor: '#fde8ea', textColor: '#c1121f',
        text: `Add at least ${needed} more exercise${needed !== 1 ? 's' : ''} — save disabled`,
      };
    }
    if (estimatedMinutes < 30) {
      return {
        bgColor: '#fff3cd', textColor: '#9a5f0f',
        text: `Minimum reached — consider adding more for a 30+ min session`,
      };
    }
    return {
      bgColor: '#d8f3dc', textColor: '#2d6a4f',
      text: `Good workout length — estimated ~${estimatedMinutes} min ✓`,
    };
  }

  // Suggestions for the first uncovered sub-target (bottom AI panel)
  const firstGapSuggestions = useMemo(() => {
    if (currentDayExercises.length === 0) return null;
    const muscleGroups = Array.from(
      new Set(currentDayExercises.map(e => e.muscleGroup))
    ) as MuscleGroup[];

    for (const mg of muscleGroups) {
      const covered = new Set<string>();
      currentDayExercises.filter(e => e.muscleGroup === mg).forEach(ex => {
        const st = ex.subTarget ?? getByName(ex.name)?.subTarget;
        if (st) covered.add(st);
      });
      const missing = (SUB_TARGETS[mg] ?? []).find(st => !covered.has(st));
      if (missing) {
        const suggestions = getSuggestionsForSubTarget(
          mg, missing, currentDayExercises.map(e => e.name), 3
        );
        return { mg, missing, suggestions };
      }
    }
    return null;
  }, [currentDayExercises]);

  // ── Search overlay logic ─────────────────────────────────────────────────────

  const filteredSearchResults = useMemo<LibraryExercise[]>(() => {
    const lq = searchQuery.toLowerCase();
    return EXERCISE_LIBRARY.filter(ex => {
      if (searchMuscleFilters.size > 0 && !searchMuscleFilters.has(ex.muscleGroup)) return false;
      if (searchArmsSubFilter && ex.muscleGroup === 'Arms') {
        if (!ex.subTarget.startsWith(searchArmsSubFilter)) return false;
      }
      if (lq) {
        return (
          ex.name.toLowerCase().includes(lq)        ||
          ex.muscleGroup.toLowerCase().includes(lq) ||
          ex.subTarget.toLowerCase().includes(lq)   ||
          ex.equipment.some(e => e.toLowerCase().includes(lq))
        );
      }
      return true;
    });
  }, [searchQuery, searchMuscleFilters, searchArmsSubFilter]);

  // AI search debounce — fires only when library returns nothing
  useEffect(() => {
    setSearchAiResults(null);
    setSearchAiLoading(false);
    if (searchAiTimerRef.current) clearTimeout(searchAiTimerRef.current);

    if (!searchQuery || filteredSearchResults.length > 0) return;

    setSearchAiLoading(true);
    searchAiTimerRef.current = setTimeout(async () => {
      try {
        const res = await getAISearchSuggestions(searchQuery);
        setSearchAiResults(res);
      } catch {
        setSearchAiResults([]);
      } finally {
        setSearchAiLoading(false);
      }
    }, AI_DEBOUNCE_MS);

    return () => { if (searchAiTimerRef.current) clearTimeout(searchAiTimerRef.current); };
  }, [searchQuery, filteredSearchResults.length]);

  function closeSearch() {
    if (searchAiTimerRef.current) clearTimeout(searchAiTimerRef.current);
    setShowSearch(false);
    setSearchQuery('');
    setSearchMuscleFilters(new Set());
    setSearchArmsSubFilter(null);
    setSearchAiResults(null);
    setSearchAiLoading(false);
  }

  function openSearchDetail(ex: LibraryExercise) {
    setDetailExercise({
      name:        ex.name,
      muscleGroup: ex.muscleGroup,
      subTarget:   ex.subTarget,
      description: ex.description,
      emphasis:    ex.emphasis,
      equipment:   ex.equipment,
      difficulty:  ex.difficulty,
    });
  }

  function openAISearchDetail(res: AISearchResult) {
    setDetailExercise({
      name:        res.name,
      muscleGroup: res.muscleGroup,
      subTarget:   res.subTarget,
    });
  }

  function handleAddFromSearch(ex: { name: string; muscleGroup: string; subTarget?: string }) {
    const name = ex.name.trim();
    if (!name) return;
    closeSearch();
    if (currentDayExercises.find(e => e.name === name)) return;
    const entry: ExerciseEntry = {
      name,
      muscleGroup: ex.muscleGroup as MuscleGroup,
      subTarget: ex.subTarget,
    };
    const updated = [...currentDayExercises, entry];
    setExercises({ ...exercises, [currentDay]: updated });
    handleExerciseAdded(updated);
  }

  // ── Step 1 helpers ───────────────────────────────────────────────────────────

  function toggleDay(day: DayOfWeek) {
    if (selectedDays.includes(day)) {
      setSelectedDays(selectedDays.filter(d => d !== day));
    } else if (selectedDays.length < 5) {
      setSelectedDays([...selectedDays, day]);
    }
  }

  async function handleNextFromDayPicker() {
    setAiSplitLoading(true);
    try {
      const equipmentDesc = equipment.trim() || 'standard gym (barbells, dumbbells, cables, machines)';
      const rawSplit = await getSmartScheduleSplit(selectedDays, equipmentDesc);

      if (Object.keys(rawSplit).length === 0) {
        setStep('add-exercises');
        return;
      }

      setAiSuggestion(rawSplit);

      const modal: Record<string, ExerciseEntry[]> = {};
      for (const day of selectedDays) {
        const dayData = rawSplit[day];
        if (!dayData) continue;
        modal[day] = dayData.exercises.map(({ name, muscleGroup }) => {
          const libEx = getByName(name);
          return {
            name,
            muscleGroup: (libEx?.muscleGroup ?? muscleGroup) as MuscleGroup,
            subTarget: libEx?.subTarget,
          };
        });
      }
      setModalSplit(modal);
      setShowAiModal(true);
    } catch {
      setStep('add-exercises');
    } finally {
      setAiSplitLoading(false);
    }
  }

  function acceptAiSuggestion() {
    setExercises(modalSplit);
    setShowAiModal(false);
    setStep('add-exercises');
  }

  function dismissAiSuggestion() {
    setShowAiModal(false);
    setStep('add-exercises');
  }

  function removeFromModal(day: string, index: number) {
    setModalSplit(prev => ({
      ...prev,
      [day]: (prev[day] ?? []).filter((_, i) => i !== index),
    }));
  }

  // ── Step 2 helpers ───────────────────────────────────────────────────────────

  function removeExercise(index: number) {
    setExercises({
      ...exercises,
      [currentDay]: currentDayExercises.filter((_, i) => i !== index),
    });
  }

  function addFromGapSuggestion(ex: LibraryExercise) {
    if (currentDayExercises.find(e => e.name === ex.name)) {
      setGapPopup(null);
      return;
    }
    const entry: ExerciseEntry = {
      name: ex.name,
      muscleGroup: ex.muscleGroup,
      subTarget: ex.subTarget,
    };
    const updated = [...currentDayExercises, entry];
    setExercises({ ...exercises, [currentDay]: updated });
    setGapPopup(null);
    fetchSmartTipIfNeeded(updated, currentDay);
  }

  function handleExerciseAdded(updatedExercises: ExerciseEntry[]) {
    const gapFound = checkForGapAfterAdd(updatedExercises);
    if (!gapFound) {
      fetchSmartTipIfNeeded(updatedExercises, currentDay);
    }
  }

  function checkForGapAfterAdd(updatedExercises: ExerciseEntry[]): boolean {
    const muscleGroups = Array.from(
      new Set(updatedExercises.map(e => e.muscleGroup))
    ) as MuscleGroup[];

    for (const mg of muscleGroups) {
      const mgExercises = updatedExercises.filter(e => e.muscleGroup === mg);

      const covered = new Set<string>();
      for (const ex of mgExercises) {
        const st = ex.subTarget ?? getByName(ex.name)?.subTarget;
        if (st) covered.add(st);
      }

      const allSubTargets = SUB_TARGETS[mg] ?? [];
      const missing = allSubTargets.find(st => !covered.has(st));
      if (!missing) continue;

      const gapKey = `${mg}|${missing}`;
      if (shownGapsRef.current.has(gapKey)) continue;

      shownGapsRef.current.add(gapKey);

      const exerciseNames = mgExercises.map(e => e.name);
      const suggestions   = getSuggestionsForSubTarget(mg, missing, exerciseNames, 3);

      setGapPopup({ text: '', subTarget: missing, muscleGroup: mg, suggestions });
      setGapLoading(true);

      getCoverageGapText(mg, missing, exerciseNames)
        .then(text => {
          setGapPopup(prev => prev ? { ...prev, text } : null);
          setGapLoading(false);
        })
        .catch(() => {
          setGapPopup(prev =>
            prev
              ? { ...prev, text: `No ${missing} work yet — adding one keeps your ${mg} training balanced.` }
              : null
          );
          setGapLoading(false);
        });

      return true;
    }

    return false;
  }

  async function fetchSmartTipIfNeeded(
    updatedExercises: ExerciseEntry[],
    dayName: string
  ) {
    if (tipFetchingRef.current || smartTip) return;
    if (updatedExercises.length < 3) return;

    tipFetchingRef.current = true;
    try {
      const tip = await getSmartBuildingTip(
        updatedExercises.map(e => ({
          name: e.name,
          muscleGroup: e.muscleGroup,
          subTarget: e.subTarget,
        })),
        dayName
      );

      if (tip) {
        setSmartTip(tip);
        if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
        tipTimerRef.current = setTimeout(() => {
          setSmartTip(null);
          tipTimerRef.current = null;
        }, TIP_DISPLAY_MS);
      }
    } finally {
      tipFetchingRef.current = false;
    }
  }

  function dismissTip() {
    if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    setSmartTip(null);
  }

  function finishCurrentDay() {
    setSmartTip(null);
    if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    shownGapsRef.current = new Set();
    tipFetchingRef.current = false;

    if (currentDayIndex < selectedDays.length - 1) {
      setCurrentDayIndex(currentDayIndex + 1);
    } else {
      setStep('review');
    }
  }

  function goBackInStep2() {
    if (currentDayIndex > 0) {
      setCurrentDayIndex(currentDayIndex - 1);
    } else {
      setStep('pick-days');
    }
  }

  // ── Save to Supabase ─────────────────────────────────────────────────────────

  async function saveSchedule() {
    setSaving(true);
    try {
      await supabase.from('schedules').delete().eq('user_id', user!.id);

      const scheduleRows = ALL_DAYS.map(day => ({
        user_id: user!.id,
        day_of_week: day,
        activity_type: selectedDays.includes(day) ? 'lift' : 'rest',
        is_locked: true,
      }));

      const { data: inserted, error: schedErr } = await supabase
        .from('schedules')
        .insert(scheduleRows)
        .select();

      if (schedErr) throw schedErr;

      const exerciseRows: any[] = [];
      for (const sched of inserted as any[]) {
        if (sched.activity_type === 'lift') {
          const dayEx = exercises[sched.day_of_week] ?? [];
          dayEx.forEach(ex => {
            exerciseRows.push({
              schedule_id: sched.id,
              user_id: user!.id,
              name: ex.name,
              muscle_group: ex.muscleGroup,
              sub_target: ex.subTarget ?? null,
            });
          });
        }
      }

      if (exerciseRows.length > 0) {
        const { error: exErr } = await supabase.from('exercises').insert(exerciseRows);
        if (exErr) throw exErr;
      }

      router.replace('/(tabs)/schedule');
    } catch (e: any) {
      Alert.alert('Error saving schedule', e.message);
    } finally {
      setSaving(false);
    }
  }

  // ── Render ───────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading your schedule...</Text>
      </SafeAreaView>
    );
  }

  const feedback = getFeedback();

  return (
    <SafeAreaView style={styles.safe}>

      {/* Exercise detail sheet — rendered at root so it sits above all overlays */}
      <ExerciseDetailSheet
        exercise={detailExercise}
        mode="schedule"
        isAdded={detailExercise ? !!currentDayExercises.find(e => e.name === detailExercise.name) : false}
        onAdd={() => {
          if (detailExercise) {
            handleAddFromSearch({
              name:        detailExercise.name,
              muscleGroup: detailExercise.muscleGroup,
              subTarget:   detailExercise.subTarget,
            });
          }
          setDetailExercise(null);
        }}
        onRemove={() => {
          if (detailExercise) {
            const day = currentDay;
            setExercises(prev => ({
              ...prev,
              [day]: (prev[day] ?? []).filter(e => e.name !== detailExercise.name),
            }));
          }
          setDetailExercise(null);
        }}
        onClose={() => setDetailExercise(null)}
      />

      {/* ── HEADER ────────────────────────────────────────────────────────── */}
      <View style={styles.header}>
        <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>

        <View style={styles.headerTitleRow}>
          {/* Back button for step 2 and step 3 */}
          {step === 'add-exercises' && (
            <TouchableOpacity onPress={goBackInStep2} style={styles.headerBackBtn} activeOpacity={0.7}>
              <Text style={styles.headerBackBtnText}>←</Text>
            </TouchableOpacity>
          )}
          {step === 'review' && (
            <TouchableOpacity
              onPress={() => { setStep('add-exercises'); setCurrentDayIndex(selectedDays.length - 1); }}
              style={styles.headerBackBtn}
              activeOpacity={0.7}
            >
              <Text style={styles.headerBackBtnText}>←</Text>
            </TouchableOpacity>
          )}

          <View style={{ flex: 1 }}>
            <Text style={styles.title}>
              {step === 'pick-days'     && 'Choose Your Lifting Days'}
              {step === 'add-exercises' && `${currentDay}${currentFocusLabel ? ` — ${currentFocusLabel}` : ' — Build Your Day'}`}
              {step === 'review'        && 'Review Your Schedule'}
            </Text>
            {step === 'pick-days' && (
              <Text style={styles.subtitle}>Pick exactly 5 days. The other 2 become rest days.</Text>
            )}
            {step === 'add-exercises' && (
              <Text style={styles.subtitle}>
                Day {currentDayIndex + 1} of {selectedDays.length}
                {'  ·  '}{exerciseCount} exercise{exerciseCount !== 1 ? 's' : ''}
                {'  ·  '}~{estimatedMinutes} min
              </Text>
            )}
          </View>
        </View>
      </View>

      {/* ── AI SCHEDULE SUGGESTION MODAL ──────────────────────────────────── */}
      <Modal visible={showAiModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.aiModalCard}>
            <Text style={styles.aiModalTitle}>🤖 Your Smart Split</Text>
            <Text style={styles.aiModalSubtitle}>
              AI suggested this split based on your equipment — tap ✕ to remove any exercise
            </Text>

            <ScrollView style={styles.aiModalScroll} showsVerticalScrollIndicator={false}>
              {selectedDays.map(day => {
                const focusLabel = aiSuggestion?.[day]?.focusLabel ?? '';
                const dayExs = modalSplit[day] ?? [];
                return (
                  <View key={day} style={styles.aiDayBlock}>
                    <View style={styles.aiDayHeader}>
                      <Text style={styles.aiDayName}>{day}</Text>
                      {!!focusLabel && (
                        <View style={styles.aiDayBadge}>
                          <Text style={styles.aiDayBadgeText}>{focusLabel}</Text>
                        </View>
                      )}
                    </View>
                    {dayExs.map((ex, i) => (
                      <View key={i} style={styles.aiExRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.aiExName}>{ex.name}</Text>
                          <Text style={styles.aiExMuscle}>{ex.muscleGroup}</Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => removeFromModal(day, i)}
                          style={styles.aiRemoveBtn}
                        >
                          <Text style={styles.aiRemoveBtnText}>✕</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                    {dayExs.length === 0 && (
                      <Text style={styles.aiEmptyDay}>All exercises removed for this day</Text>
                    )}
                  </View>
                );
              })}
            </ScrollView>

            <TouchableOpacity style={styles.primaryButton} onPress={acceptAiSuggestion}>
              <Text style={styles.primaryButtonText}>Use This Plan</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryButton} onPress={dismissAiSuggestion}>
              <Text style={styles.secondaryButtonText}>Start From Scratch</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── GAP DETECTION POPUP MODAL ─────────────────────────────────────── */}
      <Modal visible={gapPopup !== null} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.gapCard}>
            <Text style={styles.gapTitle}>🎯 Coverage Gap Detected</Text>

            {gapLoading ? (
              <ActivityIndicator color={colors.highlight} style={{ marginVertical: spacing.sm }} />
            ) : (
              <Text style={styles.gapText}>{gapPopup?.text}</Text>
            )}

            <Text style={styles.gapSubLabel}>
              Quick adds for{' '}
              <Text style={styles.gapSubLabelBold}>{gapPopup?.subTarget}</Text>:
            </Text>

            {gapPopup?.suggestions.map((s, i) => (
              <TouchableOpacity
                key={s.id + '-gap-' + i}
                style={styles.gapSuggestionBtn}
                onPress={() => addFromGapSuggestion(s)}
              >
                <Text style={styles.gapSuggestionText}>+ {s.name}</Text>
                <Text style={styles.gapSuggestionSub}>{s.subTarget}</Text>
              </TouchableOpacity>
            ))}

            <TouchableOpacity style={styles.gapDismissBtn} onPress={() => setGapPopup(null)}>
              <Text style={styles.gapDismissText}>Ignore</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── STEP 1: PICK DAYS ─────────────────────────────────────────────── */}
      {step === 'pick-days' && (
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.counter}>{selectedDays.length} of 5 days selected</Text>

          <View style={styles.daysGrid}>
            {ALL_DAYS.map(day => {
              const selected = selectedDays.includes(day);
              const disabled = !selected && selectedDays.length >= 5;
              return (
                <TouchableOpacity
                  key={day}
                  style={[
                    styles.dayButton,
                    selected && styles.dayButtonSelected,
                    disabled && styles.dayButtonDisabled,
                  ]}
                  onPress={() => toggleDay(day)}
                  disabled={disabled}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.dayButtonText, selected && styles.dayButtonTextSelected]}>
                    {day}
                  </Text>
                  {selected && <Text style={styles.dayCheckmark}>✓</Text>}
                </TouchableOpacity>
              );
            })}
          </View>

          {selectedDays.length > 0 && (
            <View style={styles.restDaysBox}>
              <Text style={styles.restDaysLabel}>Rest days: </Text>
              <Text style={styles.restDaysText}>
                {ALL_DAYS.filter(d => !selectedDays.includes(d)).join('  ·  ') || 'None'}
              </Text>
            </View>
          )}

          <View style={styles.equipmentBox}>
            <Text style={styles.sectionLabel}>Your equipment (optional)</Text>
            <Text style={styles.equipmentHint}>
              The AI uses this to suggest the best exercises for your gym.
            </Text>
            <TextInput
              style={styles.equipmentInput}
              placeholder="e.g. barbells, dumbbells, cables, machines…"
              placeholderTextColor={colors.midGray}
              value={equipment}
              onChangeText={setEquipment}
              returnKeyType="done"
            />
          </View>

          <TouchableOpacity
            style={[
              styles.primaryButton,
              (selectedDays.length !== 5 || aiSplitLoading) && styles.buttonDisabled,
            ]}
            onPress={handleNextFromDayPicker}
            disabled={selectedDays.length !== 5 || aiSplitLoading}
            activeOpacity={0.8}
          >
            {aiSplitLoading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={colors.white} />
                <Text style={styles.primaryButtonText}>  Getting AI suggestions…</Text>
              </View>
            ) : (
              <Text style={styles.primaryButtonText}>Next: Build Exercises →</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}

      {/* ── STEP 2: ADD EXERCISES ─────────────────────────────────────────── */}
      {step === 'add-exercises' && (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* ── FIXED TOP: tip + feedback banners ───────────────────────── */}
          {smartTip && (
            <View style={styles.tipBanner}>
              <Text style={styles.tipIcon}>⚡</Text>
              <Text style={styles.tipText}>{smartTip}</Text>
              <TouchableOpacity onPress={dismissTip} style={styles.tipDismissBtn}>
                <Text style={styles.tipDismissIcon}>✕</Text>
              </TouchableOpacity>
            </View>
          )}
          {feedback && (
            <View style={[styles.feedbackBanner, { backgroundColor: feedback.bgColor }]}>
              <Text style={[styles.feedbackText, { color: feedback.textColor }]}>
                {feedback.text}
              </Text>
            </View>
          )}

          {/* ── MIDDLE: exercise list + coverage (or search overlay) ─────── */}
          <View style={styles.middleZone}>

            {/* Exercise list + coverage — hidden when search overlay is open */}
            {!showSearch && (
              <ScrollView
                contentContainerStyle={styles.middleScrollContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {currentDayExercises.length === 0 ? (
                  <View style={styles.emptyStateBox}>
                    <Text style={styles.emptyStateText}>
                      No exercises yet — use the search bar below to add exercises, or tap an AI suggestion.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.addedBox}>
                    <Text style={styles.sectionLabel}>Added to {currentDay}:</Text>
                    {currentDayExercises.map((ex, i) => (
                      <View key={i} style={styles.addedExRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.addedExName}>{ex.name}</Text>
                          {ex.subTarget && (
                            <Text style={styles.addedExSubTarget}>{ex.subTarget}</Text>
                          )}
                        </View>
                        <Text style={styles.addedExMuscle}>{ex.muscleGroup}</Text>
                        <TouchableOpacity onPress={() => removeExercise(i)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                          <Text style={styles.removeBtn}>✕</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}

                {currentDayExercises.length > 0 && (
                  <CoverageSummary exercises={currentDayExercises} />
                )}
              </ScrollView>
            )}

            {/* ── SEARCH OVERLAY — slides over the middle zone ─────────── */}
            {showSearch && (
              <View style={styles.searchOverlay}>

                {/* Search input row */}
                <View style={styles.searchInputRow}>
                  <Text style={styles.searchInputIcon}>🔍</Text>
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search or describe an exercise..."
                    placeholderTextColor={colors.midGray}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    autoFocus
                    returnKeyType="search"
                    autoCorrect={false}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity onPress={closeSearch} style={styles.searchCloseBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={styles.searchCloseBtnText}>✕</Text>
                  </TouchableOpacity>
                </View>

                {/* Muscle group filter pills */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.filterScroll}
                  contentContainerStyle={styles.filterRow}
                >
                  <TouchableOpacity
                    style={[styles.filterPill, searchMuscleFilters.size === 0 && styles.filterPillActive]}
                    onPress={() => { setSearchMuscleFilters(new Set()); setSearchArmsSubFilter(null); }}
                  >
                    <Text style={[styles.filterPillText, searchMuscleFilters.size === 0 && styles.filterPillTextActive]}>All</Text>
                  </TouchableOpacity>
                  {MUSCLE_GROUPS_LIST.map(mg => (
                    <TouchableOpacity
                      key={mg}
                      style={[styles.filterPill, searchMuscleFilters.has(mg) && styles.filterPillActive]}
                      onPress={() => {
                        const n = new Set(searchMuscleFilters);
                        if (n.has(mg)) { n.delete(mg); if (mg === 'Arms') setSearchArmsSubFilter(null); }
                        else { n.add(mg); }
                        setSearchMuscleFilters(n);
                      }}
                    >
                      <Text style={[styles.filterPillText, searchMuscleFilters.has(mg) && styles.filterPillTextActive]}>{mg}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                {/* Arms sub-section pills */}
                {searchMuscleFilters.has('Arms') && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.filterScroll}
                    contentContainerStyle={styles.filterRow}
                  >
                    {([null, 'Biceps', 'Triceps', 'Forearms'] as (string | null)[]).map(sub => {
                      const label = sub === null ? 'All Arms' : sub;
                      const active = searchArmsSubFilter === sub;
                      return (
                        <TouchableOpacity
                          key={label}
                          style={[styles.filterPill, styles.armsFilterPill, active && styles.armsFilterPillActive]}
                          onPress={() => setSearchArmsSubFilter(sub)}
                        >
                          <Text style={[styles.filterPillText, active && styles.armsFilterPillTextActive]}>{label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                {/* Results scroll */}
                <ScrollView
                  style={styles.searchResultsScroll}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  {/* ── SEARCH MODE ── */}
                  {searchQuery.length > 0 && (
                    <>
                      {filteredSearchResults.length > 0 ? (
                        <>
                          <Text style={styles.resultsCountLabel}>
                            {filteredSearchResults.length} result{filteredSearchResults.length !== 1 ? 's' : ''} for "{searchQuery}"
                          </Text>
                          {filteredSearchResults.map((ex, i) => {
                            const isAdded = !!currentDayExercises.find(e => e.name === ex.name);
                            return (
                              <View key={ex.id + '-search-' + i} style={[styles.resultRow, isAdded && styles.resultRowAdded]}>
                                <TouchableOpacity style={{ flex: 1 }} onPress={() => openSearchDetail(ex)} activeOpacity={0.7}>
                                  <Text style={styles.resultName}>{ex.name}</Text>
                                  <Text style={styles.resultSub}>{ex.muscleGroup} · {ex.subTarget}</Text>
                                  <Text style={styles.resultEquip}>{ex.equipment.slice(0, 2).join('  ·  ')}</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={[styles.resultAddBtn, isAdded && styles.resultAddBtnAdded]}
                                  onPress={() => handleAddFromSearch(ex)}
                                  activeOpacity={0.7}
                                >
                                  <Text style={[styles.resultAddBtnText, isAdded && styles.resultAddBtnTextAdded]}>
                                    {isAdded ? '✓' : '+'}
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            );
                          })}
                        </>
                      ) : (
                        /* No library results */
                        <View style={styles.noResultsBox}>
                          {searchAiLoading
                            ? <>
                                <ActivityIndicator color={colors.highlight} />
                                <Text style={styles.noResultsText}>Searching AI for "{searchQuery}"…</Text>
                              </>
                            : <Text style={styles.noResultsText}>No library match for "{searchQuery}"</Text>
                          }
                        </View>
                      )}

                      {/* Custom add row */}
                      {filteredSearchResults.length === 0 && !searchAiLoading && (
                        <View style={styles.customAddRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.customAddName}>"{searchQuery}"</Text>
                            <Text style={styles.customAddHint}>Add as custom exercise</Text>
                          </View>
                          <TouchableOpacity
                            style={styles.muscleCycleBtn}
                            onPress={() => {
                              const idx = MUSCLE_GROUPS_LIST.indexOf(customAddMuscle);
                              setCustomAddMuscle(MUSCLE_GROUPS_LIST[(idx + 1) % MUSCLE_GROUPS_LIST.length]);
                            }}
                          >
                            <Text style={styles.muscleCycleBtnText}>{customAddMuscle} ▾</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.customAddActionBtn}
                            onPress={() => handleAddFromSearch({ name: searchQuery.trim(), muscleGroup: customAddMuscle })}
                          >
                            <Text style={styles.customAddActionBtnText}>+ Add</Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {/* AI suggestions */}
                      {searchAiResults && searchAiResults.length > 0 && (
                        <>
                          <View style={styles.aiDividerRow}>
                            <View style={styles.aiDividerLine} />
                            <Text style={styles.aiDividerLabel}>AI suggestions for your search</Text>
                            <View style={styles.aiDividerLine} />
                          </View>
                          {searchAiResults.map((res, i) => {
                            const isAdded = !!currentDayExercises.find(e => e.name === res.name);
                            return (
                              <View key={i} style={[styles.resultRow, isAdded && styles.resultRowAdded]}>
                                <TouchableOpacity style={{ flex: 1 }} onPress={() => openAISearchDetail(res)} activeOpacity={0.7}>
                                  <Text style={styles.resultName}>{res.name}</Text>
                                  <Text style={styles.resultSub}>{res.muscleGroup} · {res.subTarget}</Text>
                                  <Text style={styles.resultReason}>{res.reason}</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={[styles.resultAddBtn, isAdded && styles.resultAddBtnAdded]}
                                  onPress={() => handleAddFromSearch({ name: res.name, muscleGroup: res.muscleGroup, subTarget: res.subTarget })}
                                  activeOpacity={0.7}
                                >
                                  <Text style={[styles.resultAddBtnText, isAdded && styles.resultAddBtnTextAdded]}>
                                    {isAdded ? '✓' : '+'}
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            );
                          })}
                        </>
                      )}
                    </>
                  )}

                  {/* ── BROWSE MODE (empty search) ── */}
                  {searchQuery.length === 0 && (
                    <>
                      <Text style={styles.browseHint}>Browse exercises below, or start typing to search</Text>
                      {MUSCLE_GROUPS_LIST.map(mg => {
                        if (searchMuscleFilters.size > 0 && !searchMuscleFilters.has(mg)) return null;
                        return (
                          <View key={mg} style={styles.browseSection}>
                            <Text style={styles.browseMuscleTitle}>{mg.toUpperCase()}</Text>
                            {(SUB_TARGETS[mg] ?? []).map(st => {
                              const stExs = EXERCISE_LIBRARY.filter(
                                e => e.muscleGroup === mg && e.subTarget === st
                              ).slice(0, 3);
                              if (stExs.length === 0) return null;
                              return (
                                <View key={st}>
                                  <Text style={styles.browseSubHeader}>{st}</Text>
                                  {stExs.map((ex, i) => {
                                    const isAdded = !!currentDayExercises.find(e => e.name === ex.name);
                                    return (
                                      <View key={ex.id + '-browse-' + i} style={[styles.resultRow, isAdded && styles.resultRowAdded]}>
                                        <TouchableOpacity style={{ flex: 1 }} onPress={() => openSearchDetail(ex)} activeOpacity={0.7}>
                                          <Text style={styles.resultName}>{ex.name}</Text>
                                          <Text style={styles.resultSub}>{ex.equipment.slice(0, 2).join('  ·  ')}</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                          style={[styles.resultAddBtn, isAdded && styles.resultAddBtnAdded]}
                                          onPress={() => handleAddFromSearch(ex)}
                                          activeOpacity={0.7}
                                        >
                                          <Text style={[styles.resultAddBtnText, isAdded && styles.resultAddBtnTextAdded]}>
                                            {isAdded ? '✓' : '+'}
                                          </Text>
                                        </TouchableOpacity>
                                      </View>
                                    );
                                  })}
                                </View>
                              );
                            })}
                          </View>
                        );
                      })}
                    </>
                  )}

                  <View style={{ height: spacing.xxl }} />
                </ScrollView>
              </View>
            )}
          </View>

          {/* ── FIXED BOTTOM: search trigger + AI panel + done button ─────── */}
          <View style={styles.bottomBar}>

            {/* Search bar trigger (only when overlay is closed) */}
            {!showSearch && (
              <TouchableOpacity
                style={styles.searchTrigger}
                onPress={() => setShowSearch(true)}
                activeOpacity={0.8}
              >
                <Text style={styles.searchTriggerIcon}>🔍</Text>
                <Text style={styles.searchTriggerText}>Search or describe an exercise...</Text>
              </TouchableOpacity>
            )}

            {/* AI suggestions panel: first coverage gap */}
            {!showSearch && firstGapSuggestions && (
              <View style={styles.aiSuggestPanel}>
                <Text style={styles.aiSuggestLabel}>
                  💡 Missing <Text style={styles.aiSuggestBold}>{firstGapSuggestions.missing}</Text> — quick adds:
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={styles.aiSuggestChipsRow}>
                    {firstGapSuggestions.suggestions.map((s, i) => {
                      const alreadyAdded = !!currentDayExercises.find(e => e.name === s.name);
                      if (alreadyAdded) return null;
                      return (
                        <TouchableOpacity
                          key={s.id + '-suggest-' + i}
                          style={styles.aiSuggestChip}
                          onPress={() => {
                            const entry: ExerciseEntry = {
                              name: s.name,
                              muscleGroup: s.muscleGroup,
                              subTarget: s.subTarget,
                            };
                            const updated = [...currentDayExercises, entry];
                            setExercises({ ...exercises, [currentDay]: updated });
                            handleExerciseAdded(updated);
                          }}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.aiSuggestChipText}>+ {s.name}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>
              </View>
            )}

            {/* Done / Next button */}
            <TouchableOpacity
              style={[styles.primaryButton, !canProceed && styles.buttonDisabled]}
              onPress={finishCurrentDay}
              disabled={!canProceed}
              activeOpacity={0.8}
            >
              <Text style={styles.primaryButtonText}>
                {currentDayIndex < selectedDays.length - 1
                  ? `Done with ${currentDay} → Next Day`
                  : `Done with ${currentDay} → Review`}
              </Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      )}

      {/* ── STEP 3: REVIEW ────────────────────────────────────────────────── */}
      {step === 'review' && (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.reviewIntro}>
            Here's your weekly plan. Tap Save when you're happy with it!
          </Text>

          {ALL_DAYS.map(day => {
            const isLift = selectedDays.includes(day);
            const dayEx  = exercises[day] ?? [];
            return (
              <View key={day} style={styles.reviewDayCard}>
                <View style={styles.reviewDayHeader}>
                  <Text style={styles.reviewDayName}>{day}</Text>
                  <View style={[
                    styles.reviewBadge,
                    isLift ? styles.reviewBadgeLift : styles.reviewBadgeRest,
                  ]}>
                    <Text style={styles.reviewBadgeText}>
                      {isLift ? `Lifting · ${dayEx.length} exercises` : 'Rest'}
                    </Text>
                  </View>
                </View>
                {isLift && dayEx.map((ex, i) => (
                  <View key={i} style={styles.reviewExRow}>
                    <Text style={styles.reviewExercise}>· {ex.name}</Text>
                    <Text style={styles.reviewMuscle}>{ex.muscleGroup}</Text>
                  </View>
                ))}
              </View>
            );
          })}

          <TouchableOpacity
            style={[styles.primaryButton, saving && styles.buttonDisabled]}
            onPress={saveSchedule}
            disabled={saving}
            activeOpacity={0.8}
          >
            {saving
              ? <ActivityIndicator color={colors.white} />
              : <Text style={styles.primaryButtonText}>Save My Schedule ✓</Text>
            }
          </TouchableOpacity>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

// ─── STYLES ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.offWhite },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  loadingText: { fontSize: fontSize.md, color: colors.darkGray },
  loadingRow: { flexDirection: 'row', alignItems: 'center' },

  // ── Header ────────────────────────────────────────────────────────────────

  header: {
    backgroundColor: colors.white,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.lightGray,
  },
  appLabel: {
    fontSize: fontSize.xs, fontWeight: '700', color: colors.midGray,
    letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 4,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  headerBackBtn: {
    paddingTop: 3,
    paddingRight: spacing.xs,
  },
  headerBackBtnText: {
    fontSize: fontSize.xl,
    fontWeight: '700',
    color: colors.highlight,
  },
  title:    { fontSize: fontSize.xl, fontWeight: '800', color: colors.primary },
  subtitle: { fontSize: fontSize.sm, color: colors.darkGray, marginTop: 4 },

  // ── Shared ────────────────────────────────────────────────────────────────

  body: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 60 },
  sectionLabel: {
    fontSize: fontSize.xs, fontWeight: '700', color: colors.darkGray,
    textTransform: 'uppercase', letterSpacing: 0.5,
  },
  primaryButton: {
    backgroundColor: colors.primary, borderRadius: borderRadius.md,
    paddingVertical: 15, alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.4 },
  primaryButtonText: { color: colors.white, fontSize: fontSize.md, fontWeight: '700' },
  secondaryButton: {
    borderRadius: borderRadius.md, paddingVertical: 13,
    alignItems: 'center', borderWidth: 1.5, borderColor: colors.lightGray,
  },
  secondaryButtonText: { color: colors.darkGray, fontSize: fontSize.md, fontWeight: '600' },

  // ── Step 1 ────────────────────────────────────────────────────────────────

  counter: {
    fontSize: fontSize.lg, fontWeight: '700', color: colors.primary, textAlign: 'center',
  },
  daysGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center',
  },
  dayButton: {
    width: 80, paddingVertical: 14, borderRadius: borderRadius.md,
    borderWidth: 1.5, borderColor: colors.lightGray, backgroundColor: colors.white,
    alignItems: 'center', gap: 4,
  },
  dayButtonSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayButtonDisabled: { opacity: 0.35 },
  dayButtonText: { fontSize: fontSize.md, fontWeight: '700', color: colors.black },
  dayButtonTextSelected: { color: colors.white },
  dayCheckmark: { fontSize: fontSize.xs, color: colors.white },
  restDaysBox: {
    backgroundColor: colors.white, borderRadius: borderRadius.md, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, flexDirection: 'row', flexWrap: 'wrap', gap: 4,
  },
  restDaysLabel: { fontSize: fontSize.sm, fontWeight: '600', color: colors.darkGray },
  restDaysText:  { fontSize: fontSize.sm, color: colors.midGray },
  equipmentBox: {
    backgroundColor: colors.white, borderRadius: borderRadius.md, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.xs,
  },
  equipmentHint:  { fontSize: fontSize.xs, color: colors.midGray },
  equipmentInput: {
    borderWidth: 1.5, borderColor: colors.lightGray, borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    fontSize: fontSize.md, color: colors.black, backgroundColor: colors.offWhite,
  },

  // ── AI schedule suggestion modal ──────────────────────────────────────────

  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end',
  },
  aiModalCard: {
    backgroundColor: colors.white,
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,
    padding: spacing.lg,
    maxHeight: '88%',
    gap: spacing.md,
  },
  aiModalTitle:    { fontSize: fontSize.xl, fontWeight: '800', color: colors.primary },
  aiModalSubtitle: { fontSize: fontSize.sm, color: colors.darkGray },
  aiModalScroll:   { flexGrow: 0, maxHeight: 380 },
  aiDayBlock: {
    backgroundColor: colors.offWhite, borderRadius: borderRadius.md,
    padding: spacing.md, marginBottom: spacing.sm, gap: spacing.xs,
  },
  aiDayHeader:    { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  aiDayName:      { fontSize: fontSize.lg, fontWeight: '800', color: colors.primary },
  aiDayBadge: {
    backgroundColor: colors.primary + '18', borderRadius: borderRadius.round,
    paddingHorizontal: spacing.sm, paddingVertical: 2,
  },
  aiDayBadgeText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.primary },
  aiExRow:        { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  aiExName:       { fontSize: fontSize.sm, fontWeight: '600', color: colors.black },
  aiExMuscle:     { fontSize: fontSize.xs, color: colors.midGray },
  aiRemoveBtn:    { padding: 4 },
  aiRemoveBtnText:{ fontSize: fontSize.sm, color: colors.error },
  aiEmptyDay:     { fontSize: fontSize.xs, color: colors.midGray, fontStyle: 'italic' },

  // ── Gap popup modal ────────────────────────────────────────────────────────

  gapCard: {
    backgroundColor: colors.white,
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    margin: spacing.lg,
    gap: spacing.sm,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  gapTitle:        { fontSize: fontSize.lg, fontWeight: '800', color: colors.primary },
  gapText:         { fontSize: fontSize.md, color: colors.black, lineHeight: 22 },
  gapSubLabel:     { fontSize: fontSize.sm, color: colors.darkGray, marginTop: spacing.xs },
  gapSubLabelBold: { fontWeight: '700', color: colors.black },
  gapSuggestionBtn: {
    backgroundColor: colors.offWhite, borderRadius: borderRadius.md,
    padding: spacing.sm, borderWidth: 1, borderColor: colors.lightGray, gap: 2,
  },
  gapSuggestionText: { fontSize: fontSize.sm, fontWeight: '700', color: colors.highlight },
  gapSuggestionSub:  { fontSize: fontSize.xs, color: colors.midGray },
  gapDismissBtn:     { alignItems: 'center', paddingVertical: spacing.xs },
  gapDismissText:    { fontSize: fontSize.sm, color: colors.midGray },

  // ── Step 2: layout zones ──────────────────────────────────────────────────

  tipBanner: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff3cd', borderRadius: 0,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    gap: spacing.xs, borderBottomWidth: 1, borderBottomColor: '#ffc107',
  },
  tipIcon: { fontSize: fontSize.md },
  tipText: { flex: 1, fontSize: fontSize.sm, color: '#7a4f00', fontWeight: '500' },
  tipDismissBtn: { padding: 4 },
  tipDismissIcon: { fontSize: fontSize.sm, color: '#7a4f00' },

  feedbackBanner: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  feedbackText: { fontSize: fontSize.sm, fontWeight: '600', textAlign: 'center' },

  // Middle zone: contains exercise list or search overlay
  middleZone: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  middleScrollContent: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.lg,
  },

  emptyStateBox: {
    backgroundColor: colors.white,
    borderRadius: borderRadius.md,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.lightGray,
    borderStyle: 'dashed',
    alignItems: 'center',
    marginTop: spacing.lg,
  },
  emptyStateText: {
    fontSize: fontSize.sm,
    color: colors.midGray,
    textAlign: 'center',
    lineHeight: 20,
  },

  addedBox: {
    backgroundColor: colors.lightGreen,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  addedExRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  addedExName: { fontSize: fontSize.md, color: colors.black, fontWeight: '600' },
  addedExSubTarget: { fontSize: fontSize.xs, color: colors.darkGray, marginTop: 1 },
  addedExMuscle: { fontSize: fontSize.xs, color: colors.darkGray },
  removeBtn: { fontSize: fontSize.sm, color: colors.error, paddingHorizontal: spacing.xs },

  // ── Search overlay ────────────────────────────────────────────────────────

  searchOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.white,
    zIndex: 10,
  },
  searchInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.offWhite,
    borderBottomWidth: 1,
    borderBottomColor: colors.lightGray,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  searchInputIcon: { fontSize: fontSize.md },
  searchInput: {
    flex: 1,
    fontSize: fontSize.md,
    color: colors.black,
    paddingVertical: spacing.xs,
  },
  searchCloseBtn: {
    width: 30, height: 30,
    borderRadius: 15,
    backgroundColor: colors.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchCloseBtnText: { fontSize: fontSize.sm, color: colors.darkGray, fontWeight: '700' },

  filterScroll: { flexGrow: 0, backgroundColor: colors.white },
  filterRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  filterPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: borderRadius.round,
    backgroundColor: colors.offWhite,
    borderWidth: 1,
    borderColor: colors.lightGray,
  },
  filterPillActive:         { backgroundColor: colors.primary, borderColor: colors.primary },
  filterPillText:           { fontSize: fontSize.xs, fontWeight: '600', color: colors.darkGray },
  filterPillTextActive:     { color: colors.white },
  armsFilterPill:           { borderColor: '#e63946', backgroundColor: '#fff5f5' },
  armsFilterPillActive:     { backgroundColor: '#e63946', borderColor: '#e63946' },
  armsFilterPillTextActive: { color: colors.white },

  searchResultsScroll: { flex: 1 },
  resultsCountLabel: {
    fontSize: fontSize.xs, color: colors.midGray, fontWeight: '600',
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    textTransform: 'uppercase', letterSpacing: 0.5,
  },

  noResultsBox: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  noResultsText: {
    fontSize: fontSize.sm,
    color: colors.darkGray,
    textAlign: 'center',
  },

  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.lightGray,
    gap: spacing.sm,
    backgroundColor: colors.white,
  },
  resultRowAdded: { backgroundColor: '#f0fdf4' },
  resultName:  { fontSize: fontSize.md, fontWeight: '700', color: colors.black },
  resultSub:   { fontSize: fontSize.xs, color: colors.highlight, fontWeight: '600', marginTop: 1 },
  resultEquip: { fontSize: fontSize.xs, color: colors.midGray, marginTop: 1 },
  resultReason:{ fontSize: fontSize.xs, color: colors.darkGray, fontStyle: 'italic', marginTop: 1 },
  resultAddBtn: {
    width: 34, height: 34,
    borderRadius: 17,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  resultAddBtnAdded:     { backgroundColor: colors.lightGreen },
  resultAddBtnText:      { fontSize: fontSize.md, fontWeight: '800', color: colors.white },
  resultAddBtnTextAdded: { color: colors.green },

  customAddRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.offWhite,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.lightGray,
  },
  customAddName: { fontSize: fontSize.sm, fontWeight: '700', color: colors.black },
  customAddHint: { fontSize: fontSize.xs, color: colors.midGray },
  muscleCycleBtn: {
    backgroundColor: colors.white,
    borderRadius: borderRadius.round,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.lightGray,
  },
  muscleCycleBtnText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.primary },
  customAddActionBtn: {
    backgroundColor: colors.highlight,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  customAddActionBtnText: { color: colors.white, fontWeight: '700', fontSize: fontSize.sm },

  aiDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginVertical: spacing.md,
  },
  aiDividerLine:  { flex: 1, height: 1, backgroundColor: colors.lightGray },
  aiDividerLabel: { fontSize: fontSize.xs, fontWeight: '700', color: colors.highlight },

  browseHint: {
    fontSize: fontSize.xs,
    color: colors.midGray,
    textAlign: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  browseSection:    { marginBottom: spacing.sm },
  browseMuscleTitle:{
    fontSize: fontSize.md, fontWeight: '800', color: colors.primary,
    paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.xs,
  },
  browseSubHeader: {
    fontSize: fontSize.xs, fontWeight: '700', color: colors.midGray,
    letterSpacing: 0.8, textTransform: 'uppercase',
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
  },

  // ── Bottom bar ────────────────────────────────────────────────────────────

  bottomBar: {
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.lightGray,
    padding: spacing.md,
    gap: spacing.sm,
  },
  searchTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.offWhite,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.lightGray,
    gap: spacing.xs,
  },
  searchTriggerIcon: { fontSize: fontSize.md },
  searchTriggerText: { fontSize: fontSize.md, color: colors.midGray, flex: 1 },

  aiSuggestPanel: {
    backgroundColor: colors.primary + '08',
    borderRadius: borderRadius.md,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.primary + '20',
    gap: spacing.xs,
  },
  aiSuggestLabel:    { fontSize: fontSize.xs, color: colors.darkGray, fontWeight: '500' },
  aiSuggestBold:     { fontWeight: '700', color: colors.primary },
  aiSuggestChipsRow: { flexDirection: 'row', gap: spacing.xs, paddingRight: spacing.md },
  aiSuggestChip: {
    backgroundColor: colors.primary,
    borderRadius: borderRadius.round,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  aiSuggestChipText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.white },

  // ── Step 3 ────────────────────────────────────────────────────────────────

  reviewIntro: { fontSize: fontSize.md, color: colors.darkGray, textAlign: 'center' },
  reviewDayCard: {
    backgroundColor: colors.white, borderRadius: borderRadius.md, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.xs,
  },
  reviewDayHeader:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reviewDayName:    { fontSize: fontSize.lg, fontWeight: '700', color: colors.black },
  reviewBadge:      { paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: borderRadius.round },
  reviewBadgeLift:  { backgroundColor: colors.lightGreen },
  reviewBadgeRest:  { backgroundColor: colors.lightGray },
  reviewBadgeText:  { fontSize: fontSize.xs, fontWeight: '700', color: colors.black },
  reviewExRow:      { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  reviewExercise:   { flex: 1, fontSize: fontSize.sm, color: colors.darkGray, paddingLeft: spacing.sm },
  reviewMuscle:     { fontSize: fontSize.xs, color: colors.midGray },
});
