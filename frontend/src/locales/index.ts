import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { Language } from '../types'
import hi from './hi'
import ta from './ta'
import te from './te'

/**
 * The English text is the key, so anything not yet translated appears in English.
 * To add a language: create its file, then add it to `resources` and `LANGUAGES`.
 * Emergency instructions are deliberately left in English until clinically reviewed.
 */
export const LANGUAGES: [Language, string][] = [['en', 'English'], ['ta', 'தமிழ்'], ['hi', 'हिन्दी'], ['te', 'తెలుగు']]
const KEY = 'hp.language'

void i18n.use(initReactI18next).init({
  resources: { ta: { translation: ta }, hi: { translation: hi }, te: { translation: te } },
  lng: localStorage.getItem(KEY) ?? 'en',
  fallbackLng: false,
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
})
document.documentElement.lang = i18n.language

export function setLanguage(language: Language) {
  localStorage.setItem(KEY, language)
  document.documentElement.lang = language
  void i18n.changeLanguage(language)
}
export default i18n
