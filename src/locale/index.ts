export * from "./resources";
export * from "./types";

import i18next from "i18next";
import { resources } from "./resources";
import { defaultConfig } from "../store/store";

/**
 * Initialize or update i18next with the target locale.
 * Handles both initial setup and language changes.
 * Falls back to defaultConfig.locale if no locale provided.
 */
export const initializeLocale = async (locale?: string): Promise<void> => {
  const targetLocale = locale ?? defaultConfig.locale;

  if (i18next.isInitialized) {
    if (i18next.language === targetLocale) return;
    await i18next.changeLanguage(targetLocale);
  } else {
    await i18next.init({
      lng: targetLocale,
      fallbackLng: "en",
      resources,
      // Translations are rendered as text, so escaping would show up as HTML entities
      interpolation: { escapeValue: false },
    });
  }
};
