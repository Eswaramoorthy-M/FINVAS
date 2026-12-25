// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { test, expect, afterEach } from 'vitest'
import { AuthPage } from '@/features/auth/presentation/auth-page'
import i18n, { languages } from '@/i18n'
afterEach(cleanup)
test('all locales have the full set of translated controls', () => {
  const keys = Object.keys(i18n.getResourceBundle('en', 'translation')).sort()
  for (const language of Object.keys(languages))
    expect(Object.keys(i18n.getResourceBundle(language, 'translation')).sort()).toEqual(keys)
})
test('blank sign-in is rejected by accessible controls', async () => {
  render(
    <MemoryRouter>
      <AuthPage services={null} mode="login" token="" onLogin={() => {}} />
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByText('Enter a valid email address.')).toBeTruthy()
  expect(screen.getByLabelText('Email address').getAttribute('aria-invalid')).toBe('true')
})

test('missing settings do not grant access', async () => {
  let opened = false
  render(
    <MemoryRouter>
      <AuthPage
        services={null}
        mode="login"
        token=""
        onLogin={() => {
          opened = true
        }}
      />
    </MemoryRouter>,
  )
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'user@example.test' },
  })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'example' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByText(i18n.t('setup'))).toBeTruthy()
  expect(opened).toBe(false)
})
