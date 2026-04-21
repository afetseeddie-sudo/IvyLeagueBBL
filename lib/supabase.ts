// SUPABASE CLIENT
// Single instance used by every screen in the app.
// Credentials are hardcoded — EAS production builds do not support
// process.env or .env files without additional configuration.

// URL polyfill — must appear before createClient is called.
// Also imported at the top of app/_layout.tsx for belt-and-suspenders
// safety, but having it here ensures it runs even if the module is
// evaluated before the root layout.
import 'react-native-url-polyfill/auto';

import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

const supabaseUrl      = 'https://wnuzcukqczkbgmceipbp.supabase.co';
const supabaseAnonKey  = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndudXpjdWtxY3prYmdtY2VpcGJwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ5MDY0NjUsImV4cCI6MjA5MDQ4MjQ2NX0.qleMNne1ZxMHOxVcJnVWfP8GzovmwfEcVyDm-n-XTAI';
//                        ↑ Go to supabase.com → your project → Settings → API
//                          Copy the "anon public" key (starts with eyJhbGci...)
//                          It is ~200 characters long.

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage:            AsyncStorage,
    autoRefreshToken:   false,
    persistSession:     false,
    detectSessionInUrl: false,
  },
});
