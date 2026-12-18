"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: "dark",
  toggleTheme: () => {},
  setTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("dark");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setThemeState("dark");
    document.documentElement.classList.add("dark");
    try {
      const storedTheme = localStorage.getItem("fdr-guardian-theme");
      if (storedTheme !== "dark") {
        localStorage.setItem("fdr-guardian-theme", "dark");
      }
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, []);

  const setTheme = (_newTheme: Theme) => {
    void _newTheme;
    // Obsidian Dark is the single authoritative FDR Control Room theme.
    // Any cached or legacy "light" request is normalized to dark Obsidian to prevent white-surface regressions.
    setThemeState("dark");
    document.documentElement.classList.add("dark");
    try {
      localStorage.setItem("fdr-guardian-theme", "dark");
    } catch {
      // Ignore storage errors
    }
  };

  const toggleTheme = () => {
    setTheme("dark");
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
