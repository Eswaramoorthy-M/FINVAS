import { Globe2, ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { languages } from '@/i18n'
export function Brand() {
  return (
    <div className="brand">
      <img src="/mark.svg" width={39} height={39} alt="" />
      FinVas
    </div>
  )
}
export function Language({ save }: { save?: (lng: string) => void }) {
  const { t, i18n } = useTranslation()
  return (
    <label className="language">
      <Globe2 size={17} aria-hidden />
      <select
        aria-label={t('language')}
        value={i18n.language}
        onChange={(e) => {
          const lng = e.target.value
          void i18n.changeLanguage(lng)
          save?.(lng)
        }}
      >
        {Object.entries(languages).map(([value, label]) => (
          <option key={value} lang={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDown size={15} aria-hidden />
    </label>
  )
}
