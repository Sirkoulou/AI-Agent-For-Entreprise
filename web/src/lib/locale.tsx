"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { setTextLocale, type TextLocale } from "@/lib/texts";

type LocaleContextValue = {
  locale: TextLocale;
  setLocale: (locale: TextLocale) => void;
};

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined);

function detectBrowserLocale(): TextLocale {
  if (typeof window === "undefined") return "fr";
  const browserLocale = navigator.languages?.[0] ?? navigator.language;
  return browserLocale.toLowerCase().startsWith("en") ? "en" : "fr";
}

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<TextLocale>("fr");

  const setLocale = useCallback((nextLocale: TextLocale) => {
    setTextLocale(nextLocale);
    setLocaleState(nextLocale);
    if (typeof window !== "undefined") {
      document.documentElement.lang = nextLocale;
    }
  }, []);

  useEffect(() => {
    // Remove preferences written by previous builds so they cannot override the browser.
    window.localStorage.removeItem("ai-entreprise:locale");
    window.localStorage.removeItem("ai-entreprise:locale-preference");
    const detectedLocale = detectBrowserLocale();
    const timer = window.setTimeout(() => setLocale(detectedLocale), 0);
    return () => window.clearTimeout(timer);
  }, [setLocale]);

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const context = useContext(LocaleContext);
  if (!context) throw new Error("useLocale must be used inside LocaleProvider");
  return context;
}
