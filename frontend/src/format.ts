import { language, t } from './prefs'

const number = (value: number, digits = 0) =>
  value.toLocaleString(language, { minimumFractionDigits: digits, maximumFractionDigits: digits })

export function bytes(value: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return `${number(value, unit > 0 && value < 100 ? 1 : 0)} ${units[unit]}`
}
export const rate = (value: number) => `${bytes(value)}/s`
export const percent = (value: number) => `${number(value)} %`
export const decimal = (value: number) => number(value, 2)
export function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24)
  if (days) return `${days} d ${hours % 24} h`
  if (hours) return `${hours} h ${minutes % 60} min`
  return minutes ? `${minutes} min` : t('menos de 1 min', 'under 1 min')
}
export const clock = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString(language, { hour12: false })
export const date = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short', hour12: false })
