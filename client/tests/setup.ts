import { beforeEach, vi } from 'vitest'
import { chooseLanguage } from '../src/language'
import '../src/index.css'
import '../src/components/app/App.css'
import '../src/components/account/CustomerAccount.css'

beforeEach(() => {
  chooseLanguage('en')
  vi.stubGlobal('fetch', vi.fn(async (url: unknown) => { throw new Error('Unexpected request: ' + url) }))
})
