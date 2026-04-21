// WATER TAB
// Daily water goal: 1.5 litres = 6 glasses of 250ml each.
// Tap a glass to fill it. Tap a filled glass to unfill back to that point.
// Syncs with Supabase in real time.
// Shows every other user's water progress at the bottom.

import React, { useState, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  ActivityIndicator, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '@/lib/supabase';
import { useUser } from '@/context/UserContext';
import { colors, spacing, fontSize, borderRadius } from '@/constants/theme';

const TOTAL_GLASSES = 6;
const ML_PER_GLASS = 250;

interface UserWater { id: string; name: string; glasses_count: number; }

function todayStr() { return new Date().toISOString().split('T')[0]; }

export default function WaterScreen() {
  const { user } = useUser();
  const [glassesCount, setGlassesCount] = useState(0);
  const [logId, setLogId] = useState<string | null>(null);
  const [otherUsers, setOtherUsers] = useState<UserWater[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(useCallback(() => { loadData(); }, [user]));

  async function loadData(isRefresh = false) {
    if (!user) return;
    if (isRefresh) setRefreshing(true); else setLoading(true);
    try {
      // Load current user's water for today
      const { data: myLog } = await supabase
        .from('water_logs')
        .select('*')
        .eq('user_id', user.id)
        .eq('date', todayStr())
        .maybeSingle();

      setGlassesCount(myLog?.glasses_count || 0);
      setLogId(myLog?.id || null);

      // Load all other users' water for today
      const { data: allUsers } = await supabase.from('users').select('id, name');
      const { data: allWater } = await supabase
        .from('water_logs')
        .select('*')
        .eq('date', todayStr());

      const others: UserWater[] = (allUsers || [])
        .filter((u: any) => u.id !== user.id)
        .map((u: any) => {
          const waterLog = (allWater || []).find((w: any) => w.user_id === u.id);
          return { id: u.id, name: u.name, glasses_count: waterLog?.glasses_count || 0 };
        });

      setOtherUsers(others);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function handleGlassTap(glassNumber: number) {
    // glassNumber is 1-based (1 to 6)
    // If tapping an unfilled glass → fill up to that glass (set count = glassNumber)
    // If tapping a filled glass → unfill back to just before it (set count = glassNumber - 1)
    const newCount = glassNumber <= glassesCount
      ? glassNumber - 1   // tapping a filled glass → unfill back
      : glassNumber;       // tapping an empty glass → fill up to here

    setGlassesCount(newCount); // Optimistic update

    try {
      if (logId) {
        await supabase.from('water_logs').update({ glasses_count: newCount }).eq('id', logId);
      } else {
        const { data } = await supabase
          .from('water_logs')
          .insert([{ user_id: user!.id, date: todayStr(), glasses_count: newCount }])
          .select()
          .single();
        setLogId(data?.id || null);
      }
    } catch (e) {
      setGlassesCount(glassesCount); // Revert on error
    }
  }

  const progressPct = Math.round((glassesCount / TOTAL_GLASSES) * 100);
  const totalMl = glassesCount * ML_PER_GLASS;

  function getMotivationalMessage(count: number): string {
    if (count === 0) return 'Stay hydrated today! 💧';
    if (count === 1) return 'Great start — keep it up!';
    if (count === 2) return 'Two down, building momentum!';
    if (count === 3) return 'Halfway there! You\'re doing great 💪';
    if (count === 4) return 'Almost there — two more to go!';
    if (count === 5) return 'One more glass — finish strong!';
    return 'Goal reached! You\'re crushing it! 🎉';
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>
          <Text style={styles.screenTitle}>Water Tracker</Text>
        </View>
        <View style={styles.centered}><ActivityIndicator size="large" color={colors.primary} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>
        <Text style={styles.screenTitle}>Water Tracker</Text>
        {user && <Text style={styles.greeting}>Hey, {user.name}!</Text>}
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />}
      >
        {/* ── MY WATER ────────────────────────────────────────────────────── */}
        <View style={styles.myWaterCard}>
          <Text style={styles.goalLabel}>Daily Goal: 1.5L</Text>
          <Text style={styles.progressLabel}>
            {totalMl}ml · {glassesCount}/{TOTAL_GLASSES} glasses
          </Text>

          {/* 6 Glass Icons */}
          <View style={styles.glassesRow}>
            {Array.from({ length: TOTAL_GLASSES }, (_, i) => {
              const glassNum = i + 1;
              const filled = glassNum <= glassesCount;
              return (
                <TouchableOpacity
                  key={glassNum}
                  style={[styles.glass, filled && styles.glassFilled]}
                  onPress={() => handleGlassTap(glassNum)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.glassIcon}>{filled ? '🥤' : '🫙'}</Text>
                  <Text style={[styles.glassLabel, filled && styles.glassLabelFilled]}>
                    {glassNum * ML_PER_GLASS}ml
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Progress Bar */}
          <View style={styles.progressBarTrack}>
            <View style={[styles.progressBarFill, { width: `${progressPct}%` }]} />
          </View>
          <Text style={styles.progressPct}>
            {progressPct}% {glassesCount === TOTAL_GLASSES ? '🎉 Goal reached!' : `— ${TOTAL_GLASSES - glassesCount} glass${TOTAL_GLASSES - glassesCount !== 1 ? 'es' : ''} to go`}
          </Text>

          {/* Motivational message */}
          <View style={[
            styles.motivationalBanner,
            glassesCount === TOTAL_GLASSES && styles.motivationalBannerComplete,
          ]}>
            <Text style={[
              styles.motivationalText,
              glassesCount === TOTAL_GLASSES && styles.motivationalTextComplete,
            ]}>
              {getMotivationalMessage(glassesCount)}
            </Text>
          </View>
        </View>

        {/* ── OTHERS' PROGRESS ─────────────────────────────────────────────── */}
        {otherUsers.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>The League's Water Today</Text>
            {otherUsers.map(u => {
              const pct = Math.round((u.glasses_count / TOTAL_GLASSES) * 100);
              return (
                <View key={u.id} style={styles.friendWaterCard}>
                  <View style={styles.friendWaterTop}>
                    <Text style={styles.friendName}>{u.name}</Text>
                    <Text style={styles.friendGlasses}>{u.glasses_count}/{TOTAL_GLASSES} 💧</Text>
                  </View>
                  <View style={styles.progressBarTrack}>
                    <View style={[
                      styles.progressBarFill,
                      { width: `${pct}%` },
                      u.glasses_count === TOTAL_GLASSES && styles.progressBarComplete,
                    ]} />
                  </View>
                  <Text style={styles.friendPct}>{pct}%{u.glasses_count === TOTAL_GLASSES ? ' 🎉' : ''}</Text>
                </View>
              );
            })}
          </>
        )}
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
  screenTitle: { fontSize: fontSize.xxl, fontWeight: '800', color: colors.primary },
  greeting: { fontSize: fontSize.sm, color: colors.darkGray, marginTop: 4 },
  body: { padding: spacing.md, gap: spacing.md, paddingBottom: 40 },

  myWaterCard: {
    backgroundColor: colors.white, borderRadius: borderRadius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.md, alignItems: 'center',
  },
  goalLabel: { fontSize: fontSize.xl, fontWeight: '800', color: colors.primary },
  progressLabel: { fontSize: fontSize.md, color: colors.darkGray, fontWeight: '600' },

  glassesRow: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', justifyContent: 'center' },
  glass: {
    width: 72, alignItems: 'center', padding: spacing.sm, borderRadius: borderRadius.md,
    borderWidth: 2, borderColor: colors.lightGray, backgroundColor: colors.offWhite, gap: 4,
  },
  glassFilled: { borderColor: colors.waterFilled, backgroundColor: '#e0f7fa' },
  glassIcon: { fontSize: 28 },
  glassLabel: { fontSize: fontSize.xs, color: colors.midGray, fontWeight: '600' },
  glassLabelFilled: { color: colors.waterFilled },

  progressBarTrack: {
    width: '100%', height: 12, backgroundColor: colors.lightGray,
    borderRadius: borderRadius.round, overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%', backgroundColor: colors.waterFilled,
    borderRadius: borderRadius.round, minWidth: 4,
  },
  progressBarComplete: { backgroundColor: colors.green },
  progressPct: { fontSize: fontSize.sm, color: colors.darkGray, fontWeight: '600' },

  motivationalBanner: {
    width: '100%', backgroundColor: '#EFF6FF', borderRadius: borderRadius.md,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
    borderWidth: 1, borderColor: '#BFDBFE', alignItems: 'center',
  },
  motivationalBannerComplete: {
    backgroundColor: '#F0FDF4', borderColor: '#BBF7D0',
  },
  motivationalText: {
    fontSize: fontSize.md, fontWeight: '600', color: colors.accent, textAlign: 'center',
  },
  motivationalTextComplete: {
    color: colors.success,
  },

  sectionTitle: {
    fontSize: fontSize.md, fontWeight: '800', color: colors.primary,
    textTransform: 'uppercase', letterSpacing: 0.5,
  },
  friendWaterCard: {
    backgroundColor: colors.white, borderRadius: borderRadius.md, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.sm,
  },
  friendWaterTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  friendName: { fontSize: fontSize.md, fontWeight: '700', color: colors.black },
  friendGlasses: { fontSize: fontSize.sm, color: colors.darkGray },
  friendPct: { fontSize: fontSize.xs, color: colors.midGray, fontWeight: '600' },
});
