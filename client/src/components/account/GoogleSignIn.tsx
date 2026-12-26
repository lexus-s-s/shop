import { language, t } from '../../language'
import { useEffect, useRef, useState } from 'react'

type GoogleIdentity = {
  initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void
  renderButton: (element: HTMLElement, options: Record<string, string>) => void
}
declare global {
  interface Window { google?: { accounts: { id: GoogleIdentity } } }
}

let loading: Promise<GoogleIdentity> | undefined
let initialized: { clientId: string; identity: GoogleIdentity } | undefined
let handleSignIn: ((credential: string) => void) | undefined
function loadGoogle() {
  if (!loading) loading = new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    function fail() {
      script.remove()
      loading = undefined
      reject(new Error('Google unavailable'))
    }
    script.onload = () => {
      const identity = window.google?.accounts?.id
      if (typeof identity?.initialize !== 'function' || typeof identity.renderButton !== 'function') fail()
      else resolve(identity)
    }
    script.onerror = fail
    document.head.append(script)
  })
  return loading
}

export function GoogleSignIn({ clientId: configuredId, onCredential }: {
  clientId?: string
  onCredential: (value: string) => void
}) {
  const locale = language
  const container = useRef<HTMLDivElement>(null)
  const callback = useRef(onCredential)
  const [message, setMessage] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => { callback.current = onCredential }, [onCredential])
  useEffect(() => {
    let active = true
    async function setup() {
      let clientId = configuredId
      if (clientId === undefined) {
        const result = await fetch('/api/customer/google/config')
        if (!result.ok) throw new Error('Configuration unavailable')
        clientId = (await result.json()).clientId
      }
      if (!active) return
      if (typeof clientId !== 'string' || !clientId.trim()) {
        setMessage(t('Google sign-in has not been configured yet.'))
        return
      }
      const identity = await loadGoogle()
      if (!active || !container.current) return
      if (initialized?.clientId !== clientId || initialized.identity !== identity) {
        identity.initialize({ client_id: clientId, callback: response => {
          if (initialized?.clientId === clientId && initialized.identity === identity) {
            handleSignIn?.(response?.credential)
          }
        } })
        initialized = { clientId, identity }
      }
      identity.renderButton(container.current, { type: 'icon', shape: 'circle', size: 'large', theme: 'outline', locale })
      handleSignIn = credential => {
        if (typeof credential !== 'string' || !credential.trim()) {
          setMessage(t('Google sign-in could not be verified. Please try again.'))
          return
        }
        setMessage('')
        callback.current(credential)
      }
      setMessage('')
    }
    queueMicrotask(() => { if (active) setup().catch(() => { if (active) setMessage(t('Could not load Google sign-in.')) }) })
    return () => {
      active = false
      handleSignIn = undefined
    }
  }, [attempt, locale, configuredId])
  return <div><div ref={container}/>{message && <small>{message} <button type="button"
    onClick={() => retry(n => n + 1)}>{t("Try again")}</button></small>}</div>
}
