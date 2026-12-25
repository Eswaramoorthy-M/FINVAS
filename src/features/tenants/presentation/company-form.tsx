import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function CompanyForm({
  create,
  onCreated,
}: {
  create: (name: string) => Promise<void>
  onCreated: (name: string) => void
}) {
  const { t } = useTranslation()
  const [open, toggle] = useState(false)
  const [name, setName] = useState('')
  const mutation = useMutation({
    mutationFn: create,
    retry: false,
    onSuccess: (_, value) => {
      setName('')
      toggle(false)
      onCreated(value)
    },
  })
  if (!open)
    return (
      <Button onClick={() => toggle(true)}>
        <Plus />
        {t('addCompany')}
      </Button>
    )
  return (
    <form
      className="company-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim() && !mutation.isPending) mutation.mutate(name.trim())
      }}
    >
      <label>
        {t('companyName')}
        <Input
          autoFocus
          maxLength={150}
          required
          value={name}
          disabled={mutation.isPending}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <Button type="submit" disabled={!name.trim() || mutation.isPending}>
        {t('createCompany')}
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={mutation.isPending}
        onClick={() => {
          mutation.reset()
          toggle(false)
          setName('')
        }}
      >
        {t('cancel')}
      </Button>
      {mutation.isError && <p role="alert">{t('unavailable')}</p>}
    </form>
  )
}
