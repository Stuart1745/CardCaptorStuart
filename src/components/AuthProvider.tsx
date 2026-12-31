"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { User, onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { isAdminUser } from "@/lib/admin";

interface AuthContextType {
  user: User | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({ user: null, loading: true });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!auth) { setLoading(false); return; }
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      // For the next page load: whether to leave room for the owner's buttons (app/layout.tsx)
      const owner = isAdminUser(currentUser);
      try { if (owner) localStorage.setItem("ccs-owner", "1"); else localStorage.removeItem("ccs-owner"); } catch { /* private mode */ }
      document.documentElement.toggleAttribute("data-owner", owner);
      setUser(currentUser);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

/**
 * For links and buttons only the owner has: null = leave them out, otherwise a class to give them.
 * Signing back in takes a moment on every page load. Until then they are in the page but only shown
 * where the owner was here last, so they don't push the page down when it finishes. Only for things
 * that are harmless to show: it is not a check of who someone is.
 */
export function useOwnerSpot(): string | null {
  const { user, loading } = useAuth();
  return isAdminUser(user) ? "" : loading ? "owner-first" : null;
}
