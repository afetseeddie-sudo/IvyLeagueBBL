// EXERCISE SEARCH PICKER
// A full-screen modal for finding and adding exercises.
//
// Features:
//   • Live search across name, muscle group, sub-target, and equipment
//   • Text highlighting on matching words
//   • Muscle group filter pills (multi-select)
//   • Equipment filter pills (multi-select)
//   • AI fallback — when the query matches nothing in the library,
//     Claude suggests 2-3 exercises after an 800 ms debounce
//   • "Add as custom" row with cycling muscle group selector
//   • Favourites (☆/★ per exercise, saved in AsyncStorage)
//   • Recently added (last 5 unique exercises, saved in AsyncStorage)
//   • Browse mode (empty search) shows Favourites → Recents → grouped library
//
// Usage:
//   <ExerciseSearchPicker
//     visible={showPicker}
//     addedExerciseNames={currentDayExercises.map(e => e.name)}
//     onAdd={(ex) => { /* ex: { name, muscleGroup, subTarget? } */ }}
//     onRemove={(name) => { /* remove from parent list */ }}
//     onClose={() => setShowPicker(false)}
//   />

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  TextInput, ActivityIndicator, Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MuscleGroup, SUB_TARGETS } from '@/types';
import { EXERCISE_LIBRARY, LibraryExercise } from '@/lib/exerciseLibrary';
import { getAISearchSuggestions, AISearchResult } from '@/lib/anthropic';
import { colors, spacing, fontSize, borderRadius } from '@/constants/theme';
import ExerciseDetailSheet, { ExerciseInfo } from '@/components/ExerciseDetailSheet';

// ─── CONSTANTS ────────────────────────────────────────────────────────────────

const STORAGE_FAVORITES = '@ivyleague_exercise_favorites';
const STORAGE_RECENTS   = '@ivyleague_exercise_recents';
const MAX_RECENTS = 5;
const AI_DEBOUNCE_MS = 800;

const MUSCLE_GROUPS: MuscleGroup[] = ['Chest', 'Back', 'Arms', 'Shoulders', 'Core', 'Legs'];
const EQUIPMENT_OPTIONS = ['Barbell', 'Dumbbell', 'Cable', 'Machine', 'Bodyweight'];

// How many exercises to show per sub-target in browse mode
const BROWSE_PER_SUB_TARGET = 3;

// ─── TYPES ────────────────────────────────────────────────────────────────────

/** The minimal shape that the parent receives when an exercise is added. */
export interface AddableExercise {
  name: string;
  muscleGroup: string;   // Will be cast to MuscleGroup by the parent
  subTarget?: string;
}

interface Props {
  visible: boolean;
  /** Names of exercises already in the current day's list (shown with ✓). */
  addedExerciseNames: string[];
  /** Called when user adds an exercise (library, AI, or custom). */
  onAdd: (ex: AddableExercise) => void;
  /** If provided, tapping ✓ on an already-added exercise removes it. */
  onRemove?: (name: string) => void;
  /** Close the picker. */
  onClose: () => void;
}

// ─── SUB-COMPONENTS ───────────────────────────────────────────────────────────

/** Renders text with the matching portion highlighted in yellow. */
function Highlighted({
  text,
  query,
  style,
}: {
  text: string;
  query: string;
  style?: object;
}) {
  if (!query) return <Text style={style}>{text}</Text>;

  const lowerText  = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const idx = lowerText.indexOf(lowerQuery);

  if (idx === -1) return <Text style={style}>{text}</Text>;

  return (
    <Text style={style}>
      {text.slice(0, idx)}
      <Text style={[style, styles.highlight]}>
        {text.slice(idx, idx + query.length)}
      </Text>
      {text.slice(idx + query.length)}
    </Text>
  );
}

interface ExerciseRowProps {
  ex: LibraryExercise;
  isAdded: boolean;
  isFav: boolean;
  searchQuery: string;
  onToggle: () => void;
  onFavToggle: () => void;
  onInfoPress: () => void;
}

/** A single exercise row with star, name, sub-target, equipment, ℹ and +/✓ button. */
function ExerciseRow({
  ex, isAdded, isFav, searchQuery, onToggle, onFavToggle, onInfoPress,
}: ExerciseRowProps) {
  return (
    <View style={styles.exRow}>
      {/* Tap name area to open detail sheet */}
      <TouchableOpacity style={styles.exInfo} onPress={onInfoPress} activeOpacity={0.7}>
        <Highlighted text={ex.name} query={searchQuery} style={styles.exName} />
        <View style={styles.exSubRow}>
          <Text style={styles.exMuscle}>{ex.muscleGroup}</Text>
          <Text style={styles.exDot}> · </Text>
          <Highlighted text={ex.subTarget} query={searchQuery} style={styles.exSub} />
        </View>
        <Text style={styles.exEquip}>{ex.equipment.slice(0, 3).join('  ·  ')}</Text>
      </TouchableOpacity>

      {/* Favourite toggle */}
      <TouchableOpacity
        style={styles.starBtn}
        onPress={onFavToggle}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Text style={[styles.starIcon, isFav && styles.starActive]}>
          {isFav ? '★' : '☆'}
        </Text>
      </TouchableOpacity>

      {/* Add / Added toggle */}
      <TouchableOpacity
        style={[styles.toggleBtn, isAdded && styles.toggleBtnAdded]}
        onPress={onToggle}
        activeOpacity={0.75}
      >
        <Text style={[styles.toggleBtnText, isAdded && styles.toggleBtnTextAdded]}>
          {isAdded ? '✓' : '+'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────

export default function ExerciseSearchPicker({
  visible,
  addedExerciseNames,
  onAdd,
  onRemove,
  onClose,
}: Props) {
  // ── State ──────────────────────────────────────────────────────────────────

  const [searchQuery,      setSearchQuery]      = useState('');
  const [muscleFilters,    setMuscleFilters]    = useState<Set<MuscleGroup>>(new Set());
  const [armsSubFilter,    setArmsSubFilter]    = useState<string | null>(null); // null = All Arms
  const [equipFilters,     setEquipFilters]     = useState<Set<string>>(new Set());
  const [favorites,        setFavorites]        = useState<Set<string>>(new Set());
  const [recents,          setRecents]          = useState<string[]>([]);
  const [aiResults,        setAiResults]        = useState<AISearchResult[] | null>(null);
  const [aiLoading,        setAiLoading]        = useState(false);
  const [customMuscle,     setCustomMuscle]     = useState<MuscleGroup>('Chest');
  const [detailExercise,   setDetailExercise]   = useState<ExerciseInfo | null>(null);

  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Storage ────────────────────────────────────────────────────────────────

  useEffect(() => {
    AsyncStorage.multiGet([STORAGE_FAVORITES, STORAGE_RECENTS]).then(pairs => {
      const [favPair, recPair] = pairs;
      if (favPair[1]) setFavorites(new Set(JSON.parse(favPair[1])));
      if (recPair[1]) setRecents(JSON.parse(recPair[1]));
    }).catch(() => {});
  }, []);

  async function saveFavorites(next: Set<string>) {
    try { await AsyncStorage.setItem(STORAGE_FAVORITES, JSON.stringify(Array.from(next))); } catch {}
  }

  async function pushRecent(name: string) {
    const next = [name, ...recents.filter(r => r !== name)].slice(0, MAX_RECENTS);
    setRecents(next);
    try { await AsyncStorage.setItem(STORAGE_RECENTS, JSON.stringify(next)); } catch {}
  }

  // ── Filter logic ──────────────────────────────────────────────────────────

  const filteredResults = useMemo<LibraryExercise[]>(() => {
    const lq = searchQuery.toLowerCase();
    return EXERCISE_LIBRARY.filter(ex => {
      if (muscleFilters.size > 0 && !muscleFilters.has(ex.muscleGroup)) return false;
      // Arms sub-filter: when Arms is active and user picked a specific section
      if (armsSubFilter && ex.muscleGroup === 'Arms') {
        if (!ex.subTarget.startsWith(armsSubFilter)) return false;
      }
      if (equipFilters.size > 0) {
        const lower = Array.from(equipFilters).map(f => f.toLowerCase());
        if (!ex.equipment.some(e => lower.includes(e.toLowerCase()))) return false;
      }
      if (lq) {
        return (
          ex.name.toLowerCase().includes(lq)       ||
          ex.muscleGroup.toLowerCase().includes(lq) ||
          ex.subTarget.toLowerCase().includes(lq)   ||
          ex.equipment.some(e => e.toLowerCase().includes(lq))
        );
      }
      return true;
    });
  }, [searchQuery, muscleFilters, armsSubFilter, equipFilters]);

  // ── AI debounce — fires only when library returns nothing ─────────────────

  useEffect(() => {
    setAiResults(null);
    setAiLoading(false);
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);

    if (!searchQuery || filteredResults.length > 0) return;

    setAiLoading(true);
    aiTimerRef.current = setTimeout(async () => {
      try {
        const res = await getAISearchSuggestions(searchQuery);
        setAiResults(res);
      } catch {
        setAiResults([]);
      } finally {
        setAiLoading(false);
      }
    }, AI_DEBOUNCE_MS);

    return () => { if (aiTimerRef.current) clearTimeout(aiTimerRef.current); };
  }, [searchQuery, filteredResults.length]);

  // Cleanup on unmount
  useEffect(() => () => { if (aiTimerRef.current) clearTimeout(aiTimerRef.current); }, []);

  // ── Filter toggles ────────────────────────────────────────────────────────

  function toggleMuscle(mg: MuscleGroup) {
    const n = new Set(muscleFilters);
    if (n.has(mg)) {
      n.delete(mg);
      if (mg === 'Arms') setArmsSubFilter(null);
    } else {
      n.add(mg);
    }
    setMuscleFilters(n);
  }

  function toggleEquip(eq: string) {
    const n = new Set(equipFilters);
    n.has(eq) ? n.delete(eq) : n.add(eq);
    setEquipFilters(n);
  }

  // ── Add handlers ──────────────────────────────────────────────────────────

  function handleToggleLibrary(ex: LibraryExercise) {
    if (addedExerciseNames.includes(ex.name)) {
      onRemove?.(ex.name);
    } else {
      pushRecent(ex.name);
      onAdd({ name: ex.name, muscleGroup: ex.muscleGroup, subTarget: ex.subTarget });
    }
  }

  function handleAddAI(res: AISearchResult) {
    if (addedExerciseNames.includes(res.name)) return;
    pushRecent(res.name);
    onAdd({ name: res.name, muscleGroup: res.muscleGroup, subTarget: res.subTarget });
  }

  function handleAddCustom() {
    const name = searchQuery.trim();
    if (!name) return;
    pushRecent(name);
    onAdd({ name, muscleGroup: customMuscle });
    setSearchQuery('');
  }

  function cycleMuscleForCustom() {
    const idx = MUSCLE_GROUPS.indexOf(customMuscle);
    setCustomMuscle(MUSCLE_GROUPS[(idx + 1) % MUSCLE_GROUPS.length]);
  }

  // ── Detail sheet ─────────────────────────────────────────────────────────

  function openLibraryDetail(ex: LibraryExercise) {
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

  function openAIDetail(res: AISearchResult) {
    setDetailExercise({
      name:        res.name,
      muscleGroup: res.muscleGroup,
      subTarget:   res.subTarget,
    });
  }

  // ── Favourite toggle ──────────────────────────────────────────────────────

  function toggleFav(id: string) {
    const n = new Set(favorites);
    n.has(id) ? n.delete(id) : n.add(id);
    setFavorites(n);
    saveFavorites(n);
  }

  // ── Derived browse data ───────────────────────────────────────────────────

  const browseMuscleGroups: MuscleGroup[] =
    muscleFilters.size > 0 ? Array.from(muscleFilters) : MUSCLE_GROUPS;
  const showMuscleHeaders = browseMuscleGroups.length > 1;

  const favoriteExercises = EXERCISE_LIBRARY.filter(ex => favorites.has(ex.id));
  const recentExercises   = recents
    .map(n => EXERCISE_LIBRARY.find(ex => ex.name.toLowerCase() === n.toLowerCase()))
    .filter((ex): ex is LibraryExercise => !!ex);

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe}>

        {/* ── HEADER ──────────────────────────────────────────────────────── */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Add Exercises</Text>
          <TouchableOpacity onPress={onClose} style={styles.doneBtn} activeOpacity={0.7}>
            <Text style={styles.doneBtnText}>Done</Text>
          </TouchableOpacity>
        </View>

        {/* ── STICKY SECTION: search bar + filter pills ────────────────────── */}
        <View style={styles.stickySection}>

          {/* Search bar */}
          <View style={styles.searchBar}>
            <Text style={styles.searchIcon}>🔍</Text>
            <TextInput
              style={styles.searchInput}
              placeholder="Search exercises or describe what you want..."
              placeholderTextColor={colors.midGray}
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.clearIcon}>✕</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Muscle filter pills */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
            <View style={styles.filterRow}>
              <TouchableOpacity
                style={[styles.pill, muscleFilters.size === 0 && styles.pillActive]}
                onPress={() => { setMuscleFilters(new Set()); setArmsSubFilter(null); }}
              >
                <Text style={[styles.pillText, muscleFilters.size === 0 && styles.pillTextActive]}>All</Text>
              </TouchableOpacity>
              {MUSCLE_GROUPS.map(mg => (
                <TouchableOpacity
                  key={mg}
                  style={[styles.pill, muscleFilters.has(mg) && styles.pillActive]}
                  onPress={() => toggleMuscle(mg)}
                >
                  <Text style={[styles.pillText, muscleFilters.has(mg) && styles.pillTextActive]}>{mg}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          {/* Arms sub-section pills — visible only when Arms filter is active */}
          {muscleFilters.has('Arms') && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
              <View style={styles.filterRow}>
                {[null, 'Biceps', 'Triceps', 'Forearms'].map(sub => {
                  const label = sub === null ? 'All Arms' : sub;
                  const active = armsSubFilter === sub;
                  return (
                    <TouchableOpacity
                      key={label}
                      style={[styles.pill, styles.armsPill, active && styles.armsPillActive]}
                      onPress={() => setArmsSubFilter(sub)}
                    >
                      <Text style={[styles.pillText, active && styles.armsPillTextActive]}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          )}

          {/* Equipment filter pills */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
            <View style={styles.filterRow}>
              <TouchableOpacity
                style={[styles.pill, equipFilters.size === 0 && styles.pillActive]}
                onPress={() => setEquipFilters(new Set())}
              >
                <Text style={[styles.pillText, equipFilters.size === 0 && styles.pillTextActive]}>
                  Any equipment
                </Text>
              </TouchableOpacity>
              {EQUIPMENT_OPTIONS.map(eq => (
                <TouchableOpacity
                  key={eq}
                  style={[styles.pill, equipFilters.has(eq) && styles.pillActive]}
                  onPress={() => toggleEquip(eq)}
                >
                  <Text style={[styles.pillText, equipFilters.has(eq) && styles.pillTextActive]}>{eq}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        </View>

        {/* ── SCROLLABLE CONTENT ──────────────────────────────────────────── */}
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {searchQuery.length > 0 ? (
            /* ─── SEARCH RESULTS MODE ────────────────────────────────────── */
            <>
              {filteredResults.length > 0 ? (
                <>
                  <Text style={styles.resultsCount}>
                    {filteredResults.length} result{filteredResults.length !== 1 ? 's' : ''} for "{searchQuery}"
                  </Text>
                  {filteredResults.map((ex, i) => (
                    <ExerciseRow
                      key={ex.id + '-' + i}
                      ex={ex}
                      isAdded={addedExerciseNames.includes(ex.name)}
                      isFav={favorites.has(ex.id)}
                      searchQuery={searchQuery}
                      onToggle={() => handleToggleLibrary(ex)}
                      onFavToggle={() => toggleFav(ex.id)}
                      onInfoPress={() => openLibraryDetail(ex)}
                    />
                  ))}
                </>
              ) : (
                /* No library results */
                <View style={styles.noResultsBox}>
                  {aiLoading
                    ? <>
                        <ActivityIndicator color={colors.highlight} />
                        <Text style={styles.noResultsText}>
                          No exercises found — searching AI for suggestions…
                        </Text>
                      </>
                    : <Text style={styles.noResultsText}>
                        No library match for "{searchQuery}"
                      </Text>
                  }
                </View>
              )}

              {/* Custom "add anyway" row — always shown when no library match */}
              {filteredResults.length === 0 && !aiLoading && (
                <View style={styles.customAddRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.customAddName}>"{searchQuery}"</Text>
                    <Text style={styles.customAddHint}>Add as custom exercise</Text>
                  </View>
                  <TouchableOpacity style={styles.muscleCycleBtn} onPress={cycleMuscleForCustom}>
                    <Text style={styles.muscleCycleBtnText}>{customMuscle} ▾</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.customAddBtn} onPress={handleAddCustom}>
                    <Text style={styles.customAddBtnText}>+ Add</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* AI suggestions */}
              {aiResults && aiResults.length > 0 && (
                <>
                  <View style={styles.aiDivider}>
                    <View style={styles.aiDividerLine} />
                    <Text style={styles.aiDividerLabel}>AI suggestions for your search</Text>
                    <View style={styles.aiDividerLine} />
                  </View>

                  {aiResults.map((res, i) => {
                    const isAdded = addedExerciseNames.includes(res.name);
                    return (
                      <View key={i} style={styles.exRow}>
                        <TouchableOpacity
                          style={styles.exInfo}
                          onPress={() => openAIDetail(res)}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.exName}>{res.name}</Text>
                          <View style={styles.exSubRow}>
                            <Text style={styles.exMuscle}>{res.muscleGroup}</Text>
                            <Text style={styles.exDot}> · </Text>
                            <Text style={styles.exSub}>{res.subTarget}</Text>
                          </View>
                          <Text style={styles.aiReason}>{res.reason}</Text>
                          <Text style={styles.exEquip}>{res.equipment}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.toggleBtn, isAdded && styles.toggleBtnAdded]}
                          onPress={() => !isAdded && handleAddAI(res)}
                          activeOpacity={0.75}
                        >
                          <Text style={[styles.toggleBtnText, isAdded && styles.toggleBtnTextAdded]}>
                            {isAdded ? '✓' : '+'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </>
              )}
            </>
          ) : (
            /* ─── BROWSE MODE (empty search) ─────────────────────────────── */
            <>
              {/* Favourites */}
              {favoriteExercises.length > 0 && (
                <View style={styles.browseSection}>
                  <Text style={styles.browseSectionTitle}>⭐  MY FAVOURITES</Text>
                  {favoriteExercises.map((ex, i) => (
                    <ExerciseRow
                      key={ex.id + '-fav-' + i}
                      ex={ex}
                      isAdded={addedExerciseNames.includes(ex.name)}
                      isFav={true}
                      searchQuery=""
                      onToggle={() => handleToggleLibrary(ex)}
                      onFavToggle={() => toggleFav(ex.id)}
                      onInfoPress={() => openLibraryDetail(ex)}
                    />
                  ))}
                </View>
              )}

              {/* Recently added */}
              {recentExercises.length > 0 && (
                <View style={styles.browseSection}>
                  <Text style={styles.browseSectionTitle}>🕐  RECENTLY ADDED</Text>
                  {recentExercises.map((ex, i) => (
                    <ExerciseRow
                      key={ex.id + '-rec-' + i}
                      ex={ex}
                      isAdded={addedExerciseNames.includes(ex.name)}
                      isFav={favorites.has(ex.id)}
                      searchQuery=""
                      onToggle={() => handleToggleLibrary(ex)}
                      onFavToggle={() => toggleFav(ex.id)}
                      onInfoPress={() => openLibraryDetail(ex)}
                    />
                  ))}
                </View>
              )}

              {/* Browse by muscle group → sub-target */}
              {browseMuscleGroups.map(mg => {
                const lowerEquip = Array.from(equipFilters).map(f => f.toLowerCase());
                const mgExercises = EXERCISE_LIBRARY.filter(ex => {
                  if (ex.muscleGroup !== mg) return false;
                  if (lowerEquip.length > 0 && !ex.equipment.some(e => lowerEquip.includes(e.toLowerCase()))) return false;
                  return true;
                });
                if (mgExercises.length === 0) return null;

                return (
                  <View key={mg} style={styles.browseSection}>
                    {showMuscleHeaders && (
                      <Text style={styles.muscleSectionTitle}>{mg.toUpperCase()}</Text>
                    )}
                    {(SUB_TARGETS[mg] ?? []).map(st => {
                      const stExs = mgExercises.filter(e => e.subTarget === st).slice(0, BROWSE_PER_SUB_TARGET);
                      if (stExs.length === 0) return null;
                      return (
                        <View key={st}>
                          <Text style={styles.subTargetHeader}>{st}</Text>
                          {stExs.map((ex, i) => (
                            <ExerciseRow
                              key={ex.id + '-browse-' + i}
                              ex={ex}
                              isAdded={addedExerciseNames.includes(ex.name)}
                              isFav={favorites.has(ex.id)}
                              searchQuery=""
                              onToggle={() => handleToggleLibrary(ex)}
                              onFavToggle={() => toggleFav(ex.id)}
                              onInfoPress={() => openLibraryDetail(ex)}
                            />
                          ))}
                        </View>
                      );
                    })}
                  </View>
                );
              })}
            </>
          )}

          {/* Bottom padding */}
          <View style={{ height: spacing.xxl }} />
        </ScrollView>

        {/* Exercise detail sheet — rendered inside this Modal */}
        <ExerciseDetailSheet
          exercise={detailExercise}
          mode="schedule"
          isAdded={detailExercise ? addedExerciseNames.includes(detailExercise.name) : false}
          onAdd={() => {
            if (detailExercise) {
              pushRecent(detailExercise.name);
              onAdd({ name: detailExercise.name, muscleGroup: detailExercise.muscleGroup, subTarget: detailExercise.subTarget });
            }
          }}
          onRemove={() => {
            if (detailExercise) onRemove?.(detailExercise.name);
          }}
          onClose={() => setDetailExercise(null)}
        />
      </SafeAreaView>
    </Modal>
  );
}

// ─── STYLES ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.lightGray,
  },
  headerTitle: { fontSize: fontSize.lg, fontWeight: '800', color: colors.primary },
  doneBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.round,
  },
  doneBtnText: { color: colors.white, fontWeight: '700', fontSize: fontSize.sm },

  // Sticky section
  stickySection: {
    backgroundColor: colors.white,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.lightGray,
    gap: spacing.xs,
  },

  // Search bar
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.offWhite,
    borderRadius: borderRadius.md,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.lightGray,
  },
  searchIcon: { fontSize: fontSize.md },
  searchInput: {
    flex: 1,
    fontSize: fontSize.md,
    color: colors.black,
  },
  clearIcon: { fontSize: fontSize.md, color: colors.midGray },

  // Filter pills
  filterScroll: { flexGrow: 0, paddingLeft: spacing.md },
  filterRow: { flexDirection: 'row', gap: spacing.xs, paddingRight: spacing.md },
  pill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: borderRadius.round,
    backgroundColor: colors.offWhite,
    borderWidth: 1,
    borderColor: colors.lightGray,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontSize: fontSize.xs, fontWeight: '600', color: colors.darkGray },
  pillTextActive: { color: colors.white },
  // Arms sub-section pills (red tint to match the Arms muscle color)
  armsPill: { borderColor: '#e63946', backgroundColor: '#fff5f5' },
  armsPillActive: { backgroundColor: '#e63946', borderColor: '#e63946' },
  armsPillTextActive: { color: colors.white },

  // Scroll area
  scrollArea: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },

  // Results
  resultsCount: {
    fontSize: fontSize.xs,
    color: colors.midGray,
    fontWeight: '600',
    paddingVertical: spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },

  // No results
  noResultsBox: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  noResultsText: {
    fontSize: fontSize.sm,
    color: colors.darkGray,
    textAlign: 'center',
  },

  // Exercise row
  exRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.lightGray,
    gap: spacing.sm,
  },
  exInfo: { flex: 1, gap: 2 },
  exName: { fontSize: fontSize.md, fontWeight: '700', color: colors.black },
  exSubRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  exMuscle: { fontSize: fontSize.xs, color: colors.highlight, fontWeight: '600' },
  exDot: { fontSize: fontSize.xs, color: colors.midGray },
  exSub: { fontSize: fontSize.xs, color: colors.darkGray },
  exEquip: { fontSize: fontSize.xs, color: colors.midGray, marginTop: 1 },

  // Text highlight
  highlight: { backgroundColor: '#fff176', color: colors.black },

  // AI reason text
  aiReason: {
    fontSize: fontSize.xs,
    color: colors.darkGray,
    fontStyle: 'italic',
    marginTop: 1,
  },

  // Star button
  starBtn: { padding: 4 },
  starIcon: { fontSize: 18, color: colors.midGray },
  starActive: { color: '#f4a261' },

  // Add / added toggle button
  toggleBtn: {
    width: 36, height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleBtnAdded: { backgroundColor: colors.lightGreen },
  toggleBtnText: { fontSize: fontSize.md, fontWeight: '800', color: colors.white },
  toggleBtnTextAdded: { color: colors.green },

  // Custom "add anyway" row
  customAddRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.offWhite,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginVertical: spacing.sm,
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
  customAddBtn: {
    backgroundColor: colors.highlight,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  customAddBtnText: { color: colors.white, fontWeight: '700', fontSize: fontSize.sm },

  // AI suggestions divider
  aiDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginVertical: spacing.md,
  },
  aiDividerLine: { flex: 1, height: 1, backgroundColor: colors.lightGray },
  aiDividerLabel: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.highlight,
    textAlign: 'center',
  },

  // Browse mode sections
  browseSection: { marginBottom: spacing.md },
  browseSectionTitle: {
    fontSize: fontSize.xs,
    fontWeight: '800',
    color: colors.darkGray,
    letterSpacing: 1.2,
    paddingVertical: spacing.sm,
    textTransform: 'uppercase',
  },
  muscleSectionTitle: {
    fontSize: fontSize.md,
    fontWeight: '800',
    color: colors.primary,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  subTargetHeader: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.midGray,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingVertical: spacing.xs,
  },
});
