import { test, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { posix } from 'node:path'
import ts from 'typescript'

function permitted(source: string, spec: string) {
  const path = spec.startsWith('@/')
    ? 'src/' + spec.slice(2)
    : spec.startsWith('.')
      ? posix.join(posix.dirname(source), spec)
      : spec
  const provider = source.startsWith('src/infrastructure/')
  if (path.startsWith('@supabase/')) return provider
  if (path.startsWith('src/infrastructure/'))
    return provider || source === 'src/app/create-app-services.ts'
  if (source.includes('/domain/')) return path.startsWith('src/') && path.includes('/domain/')
  if (source.includes('/application/'))
    return path.startsWith('src/') && /\/(application|domain)\//.test(path)
  if (source.startsWith('src/components/')) return !/^src\/(app|features)\//.test(path)
  if (provider) return !path.includes('/presentation/') && !path.startsWith('src/app/')
  return !source.includes('/presentation/') || !path.startsWith('src/app/')
}
test('detects forbidden imports via aliases and relative paths', () => {
  const src = 'src/features/auth/presentation/page.tsx'
  for (const spec of [
    '@supabase/supabase-js',
    '@/infrastructure/supabase/client',
    '../../../infrastructure/supabase/client',
    '@/app/create-app-services',
  ])
    expect(permitted(src, spec)).toBe(false)
  expect(permitted('src/features/auth/domain/model.ts', 'react')).toBe(false)
})
test('clean architecture and file naming', () => {
  for (const name of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    const path = 'src/' + name.replaceAll('\\', '/')
    if (!/\.tsx?$/.test(path)) continue
    expect(posix.basename(path)).toMatch(/^[a-z0-9-]+(\.types)?\.tsx?$/)
    const files = ts.preProcessFile(readFileSync(path, 'utf8'), true, true).importedFiles
    for (const item of files)
      expect(permitted(path, item.fileName), path + ' -> ' + item.fileName).toBe(true)
  }
})
