// FRIENDS TAB
// Shows all users in the app automatically — no friend requests needed.
//
// At the top: a leaderboard ranked by current streak.
// For each user:
//   - Name and today's scheduled activity
//   - Current streak (🔥 weeks in a row)
//   - Water progress today (X/6 glasses)
//   - Any add-on activities logged today
//
// Exercise comparison: if you and another user both have the same exercise
// in your schedules, a comparison card shows your last logged weights.

import React, { useState, useCallback } from 'react';
import {
  View, Text, ScrollView, StyleSheet,
  ActivityIndicator, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '@/lib/supabase';
import { useUser } from '@/context/UserContext';
import { colors, spacing, fontSize, borderRadius } from '@/constants/theme';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function todayStr() { return new Date().toISOString().split('T')[0]; }
function todayDay() { return DAYS[new Date().getDay()]; }

interface FriendData {
  id: string;
  name: string;
  todayActivity: string;
  streak: number;
  waterCount: number;
  addons: string[];
}

interface ComparisonCard {
  exerciseName: string;
  friendName: string;
  myWeight: number | null;
  friendWeight: number | null;
}

export default function FriendsScreen() {
  const { user } = useUser();
  const [friends, setFriends] = useState<FriendData[]>([]);
  const [comparisons, setComparisons] = useState<ComparisonCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(useCallback(() => { loadData(); }, [user]));

  async function loadData(isRefresh = false) {
    if (!user) return;
    if (isRefresh) setRefreshing(true); else setLoading(true);
    try {
      const today = todayDay();

      // Fetch all users
      const { data: allUsers } = await supabase.from('users').select('id, name');
      if (!allUsers) return;

      // Fetch today's schedules for all users
      const { data: allSchedules } = await supabase
        .from('schedules')
        .select('user_id, activity_type, day_of_week')
        .eq('day_of_week', today);

      // Fetch all streaks
      const { data: allStreaks } = await supabase.from('streaks').select('user_id, current_streak');

      // Fetch today's water logs
      const { data: allWater } = await supabase
        .from('water_logs').select('user_id, glasses_count').eq('date', todayStr());

      // Fetch today's addon logs
      const { data: allAddons } = await supabase
        .from('workout_logs')
        .select('user_id, activity_type')
        .eq('date', todayStr())
        .eq('log_type', 'addon');

      // Build friend data objects
      const friendList: FriendData[] = allUsers
        .filter((u: any) => u.id !== user.id)
        .map((u: any) => {
          const sched = (allSchedules || []).find((s: any) => s.user_id === u.id);
          const streak = (allStreaks || []).find((s: any) => s.user_id === u.id);
          const water = (allWater || []).find((w: any) => w.user_id === u.id);
          const addons = (allAddons || [])
            .filter((a: any) => a.user_id === u.id)
            .map((a: any) => a.activity_type);
          return {
            id: u.id,
            name: u.name,
            todayActivity: sched?.activity_type || 'rest',
            streak: streak?.current_streak || 0,
            waterCount: water?.glasses_count || 0,
            addons,
          };
        });

      // Sort by streak descending for the leaderboard
      friendList.sort((a, b) => b.streak - a.streak);
      setFriends(friendList);

      // Build exercise comparison cards
      await buildComparisons(allUsers, today);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function buildComparisons(allUsers: any[], today: string) {
    // Get current user's exercises
    const { data: mySchedule } = await supabase
      .from('schedules')
      .select('id, exercises(id, name)')
      .eq('user_id', user!.id)
      .eq('day_of_week', today)
      .eq('activity_type', 'lift')
      .maybeSingle();

    if (!mySchedule?.exercises?.length) return;

    const myExerciseNames: string[] = mySchedule.exercises.map((e: any) => e.name.toLowerCase());
    const myExerciseMap: Record<string, string> = {}; // lowercase name → id
    mySchedule.exercises.forEach((e: any) => { myExerciseMap[e.name.toLowerCase()] = e.id; });

    const cards: ComparisonCard[] = [];

    for (const other of allUsers.filter((u: any) => u.id !== user!.id)) {
      // Get this other user's exercises for today
      const { data: theirSchedule } = await supabase
        .from('schedules')
        .select('id, exercises(id, name)')
        .eq('user_id', other.id)
        .eq('day_of_week', today)
        .eq('activity_type', 'lift')
        .maybeSingle();

      if (!theirSchedule?.exercises?.length) continue;

      for (const theirEx of theirSchedule.exercises as any[]) {
        const lowerName = theirEx.name.toLowerCase();
        if (!myExerciseNames.includes(lowerName)) continue;

        // Shared exercise found — get last weights for both users
        const myExId = myExerciseMap[lowerName];

        const { data: myLastLog } = await supabase
          .from('workout_logs')
          .select('sets')
          .eq('user_id', user!.id)
          .eq('exercise_id', myExId)
          .not('sets', 'is', null)
          .order('date', { ascending: false })
          .limit(1)
          .maybeSingle();

        const { data: theirLastLog } = await supabase
          .from('workout_logs')
          .select('sets')
          .eq('user_id', other.id)
          .eq('exercise_id', theirEx.id)
          .not('sets', 'is', null)
          .order('date', { ascending: false })
          .limit(1)
          .maybeSingle();

        const myTopSet = myLastLog?.sets?.[0];
        const theirTopSet = theirLastLog?.sets?.[0];

        cards.push({
          exerciseName: theirEx.name,
          friendName: other.name,
          myWeight: myTopSet?.weight ?? null,
          friendWeight: theirTopSet?.weight ?? null,
        });
      }
    }

    setComparisons(cards);
  }

  // ── MY STREAK ──────────────────────────────────────────────────────────────
  // We include the current user in the leaderboard, so fetch their streak too
  const [myStreak, setMyStreak] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!user) return;
    supabase.from('streaks').select('current_streak').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => setMyStreak(data?.current_streak || 0));
  }, [user]));

  // ── HELPERS ─────────────────────────────────────────────────────────────────

  function activityLabel(type: string) {
    if (type === 'lift') return '🏋️ Lifting';
    if (type === 'run') return '🏃 Running';
    if (type === 'hiit') return '⚡ HIIT';
    return '😌 Rest';
  }

  function streakLabel(n: number) {
    if (n === 0) return 'No streak yet';
    return `🔥 ${n} week${n !== 1 ? 's' : ''} in a row`;
  }

  // ── RENDER ──────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>
          <Text style={styles.screenTitle}>Friends</Text>
        </View>
        <View style={styles.centered}><ActivityIndicator size="large" color={colors.primary} /></View>
      </SafeAreaView>
    );
  }

  // Full leaderboard: me + all friends, sorted by streak
  const leaderboard = [
    { id: user?.id || '', name: user?.name || 'You', streak: myStreak, isMe: true },
    ...friends.map(f => ({ id: f.id, name: f.name, streak: f.streak, isMe: false })),
  ].sort((a, b) => b.streak - a.streak);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.appLabel}>Fit-IvyLeagueBBL</Text>
        <Text style={styles.screenTitle}>Friends</Text>
        <Text style={styles.subtitle}>Everyone in the league</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />}
      >

        {/* ── LEADERBOARD ──────────────────────────────────────────────────── */}
        <View style={styles.leaderboardCard}>
          <Text style={styles.sectionTitle}>🏆 Streak Leaderboard</Text>
          {leaderboard.map((entry, idx) => (
            <View key={entry.id} style={[styles.leaderRow, entry.isMe && styles.leaderRowMe]}>
              <Text style={styles.leaderRank}>#{idx + 1}</Text>
              <Text style={[styles.leaderName, entry.isMe && styles.leaderNameMe]}>
                {entry.name}{entry.isMe ? ' (You)' : ''}
              </Text>
              <Text style={styles.leaderStreak}>
                {entry.streak > 0 ? `🔥 ${entry.streak}` : '—'}
              </Text>
            </View>
          ))}
          {leaderboard.length === 1 && (
            <Text style={styles.emptyNote}>No other users yet — invite some friends!</Text>
          )}
        </View>

        {/* ── EXERCISE COMPARISONS ──────────────────────────────────────────── */}
        {comparisons.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>⚖️ Head-to-Head</Text>
            {comparisons.map((c, i) => (
              <View key={i} style={styles.comparisonCard}>
                <Text style={styles.comparisonExercise}>{c.exerciseName}</Text>
                <Text style={styles.comparisonSubtitle}>You vs {c.friendName}</Text>
                <View style={styles.comparisonRow}>
                  <View style={styles.comparisonSide}>
                    <Text style={styles.comparisonSideLabel}>You</Text>
                    <Text style={styles.comparisonWeight}>
                      {c.myWeight != null ? `${c.myWeight} lbs` : 'Not logged'}
                    </Text>
                  </View>
                  <Text style={styles.comparisonVs}>VS</Text>
                  <View style={styles.comparisonSide}>
                    <Text style={styles.comparisonSideLabel}>{c.friendName}</Text>
                    <Text style={styles.comparisonWeight}>
                      {c.friendWeight != null ? `${c.friendWeight} lbs` : 'Not logged'}
                    </Text>
                  </View>
                </View>
                {c.myWeight != null && c.friendWeight != null && (
                  <Text style={styles.comparisonResult}>
                    {c.myWeight > c.friendWeight
                      ? `You're ahead by ${c.myWeight - c.friendWeight} lbs! 💪`
                      : c.myWeight < c.friendWeight
                        ? `${c.friendName} is ahead by ${c.friendWeight - c.myWeight} lbs — time to catch up!`
                        : "You're perfectly matched! 🤝"}
                  </Text>
                )}
              </View>
            ))}
          </>
        )}

        {/* ── FRIEND CARDS ──────────────────────────────────────────────────── */}
        {friends.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>👥</Text>
            <Text style={styles.emptyTitle}>No other users yet</Text>
            <Text style={styles.emptyText}>
              Everyone who signs in with any name on any phone appears here automatically.
            </Text>
          </View>
        ) : (
          <>
            <Text style={styles.sectionTitle}>The League</Text>
            {friends.map(friend => (
              <View key={friend.id} style={styles.friendCard}>
                <View style={styles.friendCardTop}>
                  <Text style={styles.friendName}>{friend.name}</Text>
                  <Text style={styles.friendActivity}>{activityLabel(friend.todayActivity)}</Text>
                </View>

                <View style={styles.friendStats}>
                  <View style={styles.friendStat}>
                    <Text style={styles.friendStatLabel}>Streak</Text>
                    <Text style={styles.friendStatValue}>{streakLabel(friend.streak)}</Text>
                  </View>
                  <View style={styles.friendStat}>
                    <Text style={styles.friendStatLabel}>Water</Text>
                    <Text style={styles.friendStatValue}>{friend.waterCount}/6 💧</Text>
                  </View>
                </View>

                {friend.addons.length > 0 && (
                  <View style={styles.addonsRow}>
                    <Text style={styles.addonLabel}>+ Extra: </Text>
                    <Text style={styles.addonValue}>{friend.addons.join(', ')}</Text>
                  </View>
                )}
              </View>
            ))}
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
  subtitle: { fontSize: fontSize.sm, color: colors.darkGray, marginTop: 4 },
  body: { padding: spacing.md, gap: spacing.md, paddingBottom: 40 },
  sectionTitle: {
    fontSize: fontSize.md, fontWeight: '800', color: colors.primary,
    textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing.xs,
  },

  // Leaderboard
  leaderboardCard: {
    backgroundColor: colors.white, borderRadius: borderRadius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.sm,
  },
  leaderRow: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs,
    borderBottomWidth: 1, borderBottomColor: colors.lightGray, gap: spacing.sm,
  },
  leaderRowMe: { backgroundColor: '#f0f4ff', borderRadius: borderRadius.sm, paddingHorizontal: spacing.xs },
  leaderRank: { width: 28, fontSize: fontSize.md, fontWeight: '700', color: colors.midGray },
  leaderName: { flex: 1, fontSize: fontSize.md, color: colors.black },
  leaderNameMe: { fontWeight: '700', color: colors.primary },
  leaderStreak: { fontSize: fontSize.md, fontWeight: '700', color: colors.black },
  emptyNote: { fontSize: fontSize.sm, color: colors.midGray, textAlign: 'center', paddingVertical: spacing.sm },

  // Comparisons
  comparisonCard: {
    backgroundColor: colors.white, borderRadius: borderRadius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.sm,
  },
  comparisonExercise: { fontSize: fontSize.lg, fontWeight: '800', color: colors.primary },
  comparisonSubtitle: { fontSize: fontSize.sm, color: colors.midGray },
  comparisonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  comparisonSide: { alignItems: 'center', gap: 4 },
  comparisonSideLabel: { fontSize: fontSize.sm, color: colors.darkGray, fontWeight: '600' },
  comparisonWeight: { fontSize: fontSize.xl, fontWeight: '800', color: colors.black },
  comparisonVs: { fontSize: fontSize.sm, fontWeight: '700', color: colors.midGray },
  comparisonResult: { fontSize: fontSize.sm, color: colors.darkGray, textAlign: 'center', fontStyle: 'italic' },

  // Friend cards
  friendCard: {
    backgroundColor: colors.white, borderRadius: borderRadius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: colors.lightGray, gap: spacing.sm,
  },
  friendCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  friendName: { fontSize: fontSize.lg, fontWeight: '700', color: colors.black },
  friendActivity: { fontSize: fontSize.sm, color: colors.darkGray },
  friendStats: { flexDirection: 'row', gap: spacing.md },
  friendStat: { flex: 1, gap: 2 },
  friendStatLabel: { fontSize: fontSize.xs, color: colors.midGray, fontWeight: '600', textTransform: 'uppercase' },
  friendStatValue: { fontSize: fontSize.sm, color: colors.black, fontWeight: '600' },
  addonsRow: { flexDirection: 'row', flexWrap: 'wrap' },
  addonLabel: { fontSize: fontSize.sm, color: colors.midGray },
  addonValue: { fontSize: fontSize.sm, color: colors.highlight, fontWeight: '600' },

  // Empty state
  emptyState: { alignItems: 'center', padding: spacing.xl },
  emptyIcon: { fontSize: 56, marginBottom: spacing.md },
  emptyTitle: { fontSize: fontSize.xl, fontWeight: '800', color: colors.primary, marginBottom: spacing.sm },
  emptyText: { fontSize: fontSize.md, color: colors.darkGray, textAlign: 'center', lineHeight: 24 },
});
