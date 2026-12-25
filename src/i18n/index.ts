import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en.json'
import ta from './ta.json'
import hi from './hi.json'
import kn from './kn.json'
import te from './te.json'
import ml from './ml.json'

export const languages = {
  en: 'English',
  ta: 'தமிழ்',
  hi: 'हिन्दी',
  kn: 'ಕನ್ನಡ',
  te: 'తెలుగు',
  ml: 'മലയാളം',
}
const resources = {
  en: { translation: en },
  ta: { translation: ta },
  hi: { translation: hi },
  kn: { translation: kn },
  te: { translation: te },
  ml: { translation: ml },
}
const key = 'finvas.language'
i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng
  localStorage.setItem(key, lng)
})
void i18n.use(initReactI18next).init({
  resources,
  lng: localStorage.getItem(key) ?? 'en',
  supportedLngs: Object.keys(languages),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})
export default i18n
