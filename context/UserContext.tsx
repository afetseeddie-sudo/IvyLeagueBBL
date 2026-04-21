// This file creates the "global user state" for the app.
// Once a user signs in on the welcome screen, their data is stored here.
// Every other screen can then access it by calling: const { user } = useUser()
//
// Without this, we'd have to pass the user object as a prop to every screen,
// every component, every child — which gets very messy very fast.

import React, { createContext, useContext, useState, ReactNode } from 'react';
import { User } from '@/types';

// This describes everything our context exposes
interface UserContextType {
  user: User | null;                         // The signed-in user (null = not signed in)
  setUser: (user: User | null) => void;      // Function to update the user
}

// Create the context with a safe default (empty functions that do nothing)
const UserContext = createContext<UserContextType>({
  user: null,
  setUser: () => {},
});

// ─── PROVIDER ────────────────────────────────────────────────────────────────
// The Provider wraps the whole app (see app/_layout.tsx) so every screen
// inside it can access the user state

export function UserProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);

  return (
    <UserContext.Provider value={{ user, setUser }}>
      {children}
    </UserContext.Provider>
  );
}

// ─── HOOK ────────────────────────────────────────────────────────────────────
// This is a shortcut. Instead of:
//   const { user } = useContext(UserContext)
// You just write:
//   const { user } = useUser()

export function useUser() {
  return useContext(UserContext);
}
