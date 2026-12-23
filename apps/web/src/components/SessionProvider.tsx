"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface UserProfile {
  userId: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  budgetPaise: number | null;
  city: string;
  addressLine: string;
  lat: number;
  lng: number;
}

interface SessionContextValue {
  authenticated: boolean;
  loading: boolean;
  email: string | null;
  profile: UserProfile | null;
  cartCount: number;
  refreshSession: () => Promise<void>;
  refreshCartCount: () => Promise<void>;
  startDemoSession: (city?: string) => Promise<boolean>;
}

const SessionContext = createContext<SessionContextValue>({
  authenticated: false,
  loading: true,
  email: null,
  profile: null,
  cartCount: 0,
  refreshSession: async () => {},
  refreshCartCount: async () => {},
  startDemoSession: async () => false,
});

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cartCount, setCartCount] = useState(0);

  const refreshCartCount = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      if (!res.ok) {
        setCartCount(0);
        return;
      }
      const data = (await res.json()) as { items?: Array<{ quantity: number }> };
      const count = (data.items ?? []).reduce((sum, item) => sum + item.quantity, 0);
      setCartCount(count);
    } catch {
      setCartCount(0);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch("/api/profile", { cache: "no-store" });
      if (!res.ok) {
        setAuthenticated(false);
        setProfile(null);
        setEmail(null);
        setCartCount(0);
        return;
      }
      const data = (await res.json()) as {
        authenticated: boolean;
        email?: string;
        profile?: UserProfile;
      };
      if (data.authenticated && data.profile) {
        setAuthenticated(true);
        setEmail(data.email ?? null);
        setProfile(data.profile);
        await refreshCartCount();
      } else {
        setAuthenticated(false);
        setProfile(null);
        setEmail(null);
        setCartCount(0);
      }
    } finally {
      setLoading(false);
    }
  }, [refreshCartCount]);

  const startDemoSession = useCallback(
    async (city?: string) => {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          diet: "veg",
          allergens: ["peanut"],
          city: city ?? "Bengaluru",
          budget: 500,
        }),
      });
      if (!res.ok) return false;
      await refreshSession();
      return true;
    },
    [refreshSession],
  );

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  return (
    <SessionContext.Provider
      value={{
        authenticated,
        loading,
        email,
        profile,
        cartCount,
        refreshSession,
        refreshCartCount,
        startDemoSession,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  return useContext(SessionContext);
}
