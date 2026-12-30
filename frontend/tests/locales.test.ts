import { expect, it } from 'vitest'
import hi from '../src/locales/hi'
import ta from '../src/locales/ta'
import te from '../src/locales/te'

it('has the same phrases, none empty, in every language', () => {
  const keys = Object.keys(ta).sort()
  for (const words of [hi, te]) expect(Object.keys(words).sort()).toEqual(keys)
  for (const words of [ta, hi, te]) expect(Object.values(words).every((w) => String(w).trim())).toBe(true)
})
