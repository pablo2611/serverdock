// Language and theme, remembered in this browser.
export type Language = 'es' | 'en'
export type Theme = 'dark' | 'light'

const read = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
const save = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* private mode */ } }

export let language: Language = read('language') === 'en' ? 'en'
  : read('language') === 'es' || navigator.language.startsWith('es') ? 'es' : 'en'
export let theme: Theme = read('theme') === 'light' ? 'light'
  : read('theme') === 'dark' || !matchMedia('(prefers-color-scheme: light)').matches ? 'dark' : 'light'

export const t = (es: string, en: string) => (language === 'es' ? es : en)

function apply() {
  document.documentElement.lang = language
  document.documentElement.dataset.theme = theme
}
export function setLanguage(value: Language) { language = value; save('language', value); apply() }
export function setTheme(value: Theme) { theme = value; save('theme', value); apply() }
apply()
