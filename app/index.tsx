// SIGN-IN SCREEN
// After login, checks if the user already has a schedule saved:
//   → No schedule → /schedule-setup (first-time setup)
//   → Has schedule → /(tabs)/schedule (home)

import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, KeyboardAvoidingView, Platform, Alert, ScrollView,
} from 'react-native';
import { router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useUser } from '@/context/UserContext';
import { colors, spacing, fontSize, borderRadius } from '@/constants/theme';
import { User } from '@/types';

export default function SignInScreen() {
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const { setUser } = useUser();

  async function handleSignIn() {
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      Alert.alert('Oops!', 'Please enter at least 2 characters for your name.');
      return;
    }
    setLoading(true);
    try {
      // Look for existing user (case-insensitive)
      const { data: existingUser } = await supabase
        .from('users')
        .select('*')
        .ilike('name', trimmedName)
        .maybeSingle();

      let userToSet: User;

      if (existingUser) {
        userToSet = existingUser as User;
      } else {
        const { data: newUser, error: createError } = await supabase
          .from('users')
          .insert([{ name: trimmedName }])
          .select()
          .single();
        if (createError || !newUser) throw new Error(createError?.message || 'Could not create profile.');
        userToSet = newUser as User;
      }

      setUser(userToSet);

      // Check if this user already has a schedule saved
      const { data: schedule } = await supabase
        .from('schedules')
        .select('id')
        .eq('user_id', userToSet.id)
        .limit(1)
        .maybeSingle();

      // New user → schedule setup   |   Returning user → home
      if (schedule) {
        router.replace('/(tabs)/schedule');
      } else {
        router.replace('/schedule-setup');
      }
    } catch (error: unknown) {
      const raw = error instanceof Error ? error.message : String(error);
      // "Network request failed" means the device couldn't reach Supabase at all
      const isNetworkError =
        raw.toLowerCase().includes('network request failed') ||
        raw.toLowerCase().includes('network error') ||
        raw.toLowerCase().includes('failed to fetch');
      const message = isNetworkError
        ? 'Cannot connect — check your internet connection and try again.'
        : raw || 'Something went wrong.';
      Alert.alert('Connection error', message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.logoArea}>
          <Text style={styles.appName}>Fit-IvyLeagueBBL</Text>
          <Text style={styles.tagline}>Your fitness journey starts here.</Text>
        </View>

        <View style={styles.formCard}>
          <Text style={styles.label}>What's your name?</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter your name..."
            placeholderTextColor={colors.midGray}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={handleSignIn}
            editable={!loading}
          />
          <TouchableOpacity
            style={[styles.button, loading && styles.buttonDisabled]}
            onPress={handleSignIn}
            disabled={loading}
            activeOpacity={0.8}
          >
            {loading ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <Text style={styles.buttonText}>Let's Go  →</Text>
            )}
          </TouchableOpacity>
        </View>

        <Text style={styles.footerNote}>
          All profiles are shared — everyone in the app can see your progress.{'\n'}No passwords needed.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  scrollContent: {
    flexGrow: 1, paddingHorizontal: spacing.lg,
    justifyContent: 'center', paddingVertical: spacing.xxl,
  },
  logoArea: { alignItems: 'center', marginBottom: spacing.xxl },
  appName: {
    fontSize: 30, fontWeight: '800', color: colors.primary,
    letterSpacing: -0.5, textAlign: 'center',
  },
  tagline: { fontSize: fontSize.md, color: colors.midGray, marginTop: spacing.md, textAlign: 'center' },
  formCard: {
    backgroundColor: colors.offWhite, borderRadius: borderRadius.lg,
    padding: spacing.lg, gap: spacing.md, borderWidth: 1, borderColor: colors.lightGray,
  },
  label: { fontSize: fontSize.lg, fontWeight: '600', color: colors.black },
  input: {
    borderWidth: 1.5, borderColor: colors.lightGray, borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    fontSize: fontSize.md, color: colors.black, backgroundColor: colors.white,
  },
  button: {
    backgroundColor: colors.primary, borderRadius: borderRadius.md,
    paddingVertical: 15, alignItems: 'center', marginTop: spacing.xs,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: colors.white, fontSize: fontSize.md, fontWeight: '700' },
  footerNote: {
    textAlign: 'center', color: colors.midGray, fontSize: fontSize.sm,
    marginTop: spacing.xl, lineHeight: 20, paddingHorizontal: spacing.md,
  },
});
