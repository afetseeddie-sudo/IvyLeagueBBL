// ROOT LAYOUT — the outermost wrapper for the entire app.
// In expo-router v6, you do NOT need to declare Stack.Screen for each route —
// the router discovers all screens automatically from the file system.
// Declaring them explicitly can actually interfere with that discovery.

// IMPORTANT: this polyfill MUST be the very first import in the entire app.
// Supabase uses the URL API internally. On a production iOS/Android build the
// global URL class doesn't exist until this polyfill runs. If it loads any
// later (e.g. inside lib/supabase.ts) the Supabase client will already have
// initialised without a working URL implementation, causing every fetch to
// throw "TypeError: Network request failed".
import 'react-native-url-polyfill/auto';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { UserProvider } from '@/context/UserContext';
import { supabase } from '@/lib/supabase';

// ── Supabase startup diagnostics ──────────────────────────────────────────────
// Log the exact credentials the running build is using so we can confirm they
// match what's in lib/supabase.ts. Remove once the API key issue is resolved.
(async () => {
  // @ts-ignore — accessing private internals for debugging only
  const url: string = (supabase as any).supabaseUrl ?? '(not found)';
  // @ts-ignore
  const key: string = (supabase as any).supabaseKey ?? '(not found)';
  const keyLen = key.length;
  const keyFirst10 = key.slice(0, 10);
  const keyLast10  = key.slice(-10);
  console.log('[Supabase] URL      :', url);
  console.log('[Supabase] Key len  :', keyLen);
  console.log('[Supabase] Key head :', keyFirst10);
  console.log('[Supabase] Key tail :', keyLast10);

  // Do a minimal live ping — list 0 rows from users, which succeeds even with
  // empty tables but fails immediately with "Invalid API key" if the key is wrong.
  const { error } = await supabase.from('users').select('id').limit(0);
  if (error) {
    console.error('[Supabase] Startup ping FAILED :', error.message, '| code:', error.code);
  } else {
    console.log('[Supabase] Startup ping OK');
  }
})();
// ──────────────────────────────────────────────────────────────────────────────

export default function RootLayout() {
  return (
    <UserProvider>
      <StatusBar style="dark" />
      {/* No explicit Stack.Screen needed — expo-router v6 finds all routes automatically */}
      <Stack screenOptions={{ headerShown: false }} />
    </UserProvider>
  );
}
