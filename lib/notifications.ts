// PUSH NOTIFICATIONS
// Handles Expo push token registration and sending workout-complete notifications
// to every other user when the current user saves their workout.
//
// Flow:
//   1. On app launch (UserContext / any screen focus) call registerForPushNotifications()
//      → stores the Expo push token in the users table
//   2. After saving a workout call notifyWorkoutComplete(userName)
//      → fetches all other users' push tokens from Supabase
//      → sends a notification to each via the Expo push API

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';

// Configure how notifications behave when the app is in the foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge:  false,
  }),
});

/**
 * Requests permission and returns the Expo push token string,
 * or null if permission was denied or the device is a simulator.
 */
export async function registerForPushNotifications(): Promise<string | null> {
  // Physical device check — simulators can't receive push notifications
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
    });
  }

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;

  if (existing !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') return null;

  try {
    const tokenData = await Notifications.getExpoPushTokenAsync({
      projectId: 'ivyleaguebbl', // matches slug in app.json
    });
    return tokenData.data;
  } catch {
    // Simulators throw here — that's fine
    return null;
  }
}

/**
 * Saves the push token to the users table so other devices can reach this user.
 * Safe to call multiple times — uses upsert logic.
 */
export async function savePushToken(userId: string, token: string) {
  await supabase
    .from('users')
    .update({ push_token: token })
    .eq('id', userId);
}

/**
 * Sends a "[name] just finished their workout — don't fall behind!" notification
 * to every other user who has a push token stored.
 */
export async function notifyWorkoutComplete(currentUserId: string, currentUserName: string) {
  try {
    // Fetch all other users' push tokens
    const { data: others } = await supabase
      .from('users')
      .select('push_token')
      .neq('id', currentUserId)
      .not('push_token', 'is', null);

    if (!others || others.length === 0) return;

    const tokens = others
      .map((u: any) => u.push_token)
      .filter((t: any) => typeof t === 'string' && t.startsWith('ExponentPushToken'));

    if (tokens.length === 0) return;

    // Send via Expo push API (no backend needed — uses Expo's free tier)
    const messages = tokens.map((to: string) => ({
      to,
      title:  'Fit-IvyLeagueBBL',
      body:   `${currentUserName} just finished their workout — don't fall behind! 💪`,
      sound:  'default',
      data:   { type: 'workout_complete', userId: currentUserId },
    }));

    await fetch('https://exp.host/--/api/v2/push/send', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(messages),
    });
  } catch {
    // Notification failure is non-critical — never block the save flow
  }
}
