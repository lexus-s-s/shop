import { afterEach, expect, test, vi } from 'vitest'
import { chooseLanguage, language, storedLanguage, t } from '../language'

afterEach(() => {
  vi.restoreAllMocks()
  chooseLanguage('en')
})

test.each([
  ['en', 'en'], ['uk', 'uk'],
])('reads the stored preference %s', (value, expected) => {
  vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(value)
  expect(storedLanguage()).toBe(expected)
})

test.each([
  { tags: ['en-US', 'uk-UA'], expected: 'en' },
  { tags: ['uk-UA', 'en'], expected: 'uk' },
  { tags: ['fr-FR', 'en-GB'], expected: 'en' },
  { tags: ['de-DE'], expected: 'uk' },
])('matches the first supported locale from $tags', ({tags, expected}) => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(tags)
  vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null)
  expect(storedLanguage()).toBe(expected)
})

test('switches the title, HTML language and labels and remembers the preference', () => {
  chooseLanguage('uk')
  expect(document.documentElement.lang).toBe('uk')
  expect(document.title).toBe('Catix - Інтернет-магазин')
  expect(storedLanguage()).toBe('uk')
  expect(t('Products')).toBe('Товари')
  expect(t('Untranslated')).toBe('Untranslated')
  chooseLanguage('en')
  expect(document.title).toBe('Catix - Online store')
  expect(document.documentElement.lang).toBe('en')
  expect(t('Products')).toBe('Products')
  expect(storedLanguage()).toBe('en')
})

test('blocked storage keeps language selection available in the current tab', () => {
  const blocked = () => { throw new DOMException('Storage blocked', 'SecurityError') }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB'])
  expect(storedLanguage()).toBe('en')
  chooseLanguage('uk')
  expect(language).toBe('uk')
  expect(t('Products')).toBe('Товари')
  chooseLanguage('en')
  expect(document.documentElement.lang).toBe('en')
})
