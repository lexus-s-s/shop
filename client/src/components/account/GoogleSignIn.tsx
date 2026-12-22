import { language, t } from '../../language'
import { useEffect, useRef, useState } from 'react'

type GoogleIdentity = {
  initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void
  renderButton: (element: HTMLElement, options: Record<string, string>) => void
}
declare global {
  interface Window { google?: { accounts: { id: GoogleIdentity } } }
}

let loading: Promise<void> | undefined
let initializedClient: string | undefined
let handleSignIn: ((credential: string) => void) | undefined
function loadGoogle() {
  if (!loading) loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => { script.remove(); loading = undefined; reject(new Error('Google unavailable')) }
    document.head.append(script)
  })
  return loading
}

export function GoogleSignIn({ onCredential }: { onCredential: (value: string) => void }) {
  const locale = language
  const container = useRef<HTMLDivElement>(null)
  const callback = useRef(onCredential)
  const [message, setMessage] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => { callback.current = onCredential }, [onCredential])
  useEffect(() => {
    let active = true
    async function setup() {
      const result = await fetch('/api/customer/google/config')
      if (!result.ok) throw new Error('Configuration unavailable')
      const { clientId } = await result.json()
      if (!active) return
      if (!clientId) {
        setMessage(t('Google sign-in has not been configured yet.'))
        return
      }
      await loadGoogle()
      if (!active || !container.current) return
      const identity = window.google?.accounts.id
      if (!identity) throw new Error('Google unavailable')
      handleSignIn = credential => callback.current(credential)
      if (initializedClient !== clientId) {
        identity.initialize({ client_id: clientId, callback: r => handleSignIn?.(r.credential) })
        initializedClient = clientId
      }
      identity.renderButton(container.current, { type: 'icon', shape: 'circle', size: 'large', theme: 'outline', locale })
      setMessage('')
    }
    queueMicrotask(() => { if (active) setup().catch(() => { if (active) setMessage(t('Could not load Google sign-in.')) }) })
    return () => {
      active = false
      handleSignIn = undefined
    }
  }, [attempt, locale])
  return <div><div ref={container}/>{message && <small>{message} <button type="button"
    onClick={() => retry(n => n + 1)}>{t("Try again")}</button></small>}</div>
}
