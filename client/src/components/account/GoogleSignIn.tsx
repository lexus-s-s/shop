import { language, t } from '../../language'
import { useEffect, useRef, useState } from 'react'

type GoogleOptions = { client_id: string } & (
  | { ux_mode: 'redirect'; login_uri: string }
  | { callback: (response: { credential: string }) => void }
)
type GoogleIdentity = {
  initialize: (options: GoogleOptions) => void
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
    const timeout = window.setTimeout(fail, 12000)
    function fail() {
      window.clearTimeout(timeout)
      script.remove()
      loading = undefined
      reject(new Error('Google unavailable'))
    }
    script.onload = () => {
      window.clearTimeout(timeout)
      const identity = window.google?.accounts?.id
      if (typeof identity?.initialize !== 'function' || typeof identity.renderButton !== 'function') fail()
      else resolve(identity)
    }
    script.onerror = fail
    document.head.append(script)
  })
  return loading
}

function isWebView() {
  const ua = navigator.userAgent
  return /\bwv\b|FBAN|FBAV|Instagram|Telegram|TikTok|Line\//i.test(ua) ||
    (/iPhone|iPad|iPod/.test(ua) && /AppleWebKit/.test(ua) && !/Safari|CriOS|FxiOS|EdgiOS/.test(ua))
}

function ExternalBrowserHint() {
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  const link = location.origin + '/'
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setManual(true)
    }
  }
  return <div className="externalBrowser">
    <small>{t('Open this page in Safari or Chrome to sign in with Google.')}</small>
    {manual ? <input aria-label="URL" readOnly value={link} onFocus={event => event.target.select()}/> :
      <button type="button" onClick={copy}>{copied ? t('Link copied') : t('Copy link')}</button>}
  </div>
}

type GoogleProps = {
  clientId?: string
  onCredential: (value: string) => void
}

export function GoogleSignIn(props: GoogleProps) {
  return isWebView() ? <ExternalBrowserHint/> : <GoogleButton {...props}/>
}

function GoogleButton({ clientId: configuredId, onCredential }: GoogleProps) {
  const locale = language
  const container = useRef<HTMLDivElement>(null)
  const callback = useRef(onCredential)
  const [message, setMessage] = useState('')
  const [ready, setReady] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => { callback.current = onCredential }, [onCredential])
  useEffect(() => {
    let active = true
    const host = container.current!
    let timer: number
    const resources = new AbortController()
    function reveal() {
      if (!active || resources.signal.aborted) return
      window.clearTimeout(timer)
      setReady(true)
    }
    function readyButton(event: Event) {
      if (!active || !(event.target instanceof HTMLIFrameElement) || !event.target.src) return
      const style = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href^="https://accounts.google.com/gsi/style"]')
      if (!style || style.sheet) return reveal()
      const options = { once: true, signal: resources.signal }
      style.addEventListener('load', reveal, options)
      style.addEventListener('error', failed, options)
    }
    function failed() {
      if (!active) return
      window.clearTimeout(timer)
      resources.abort()
      host.replaceChildren()
      setMessage(t('Could not load Google sign-in.'))
    }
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
      if (!active) return
      if (initialized?.clientId !== clientId || initialized.identity !== identity) {
        const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.matchMedia('(pointer: coarse)').matches
        identity.initialize(mobile ? {
          client_id: clientId, ux_mode: 'redirect', login_uri: location.origin + '/api/customer/google/redirect',
        } : { client_id: clientId, callback: response => {
          if (initialized?.clientId === clientId && initialized.identity === identity) {
            handleSignIn?.(response?.credential)
          }
        } })
        initialized = { clientId, identity }
      }
      // GIS briefly inserts an unstyled fallback before the real button frame loads.
      host.addEventListener('load', readyButton, { capture: true, signal: resources.signal })
      timer = window.setTimeout(failed, 12000)
      identity.renderButton(host, { type: 'icon', shape: 'circle', size: 'large', theme: 'outline', locale })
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
    queueMicrotask(() => { if (active) setup().catch(failed) })
    return () => {
      active = false
      window.clearTimeout(timer)
      resources.abort()
      host.replaceChildren()
      handleSignIn = undefined
    }
  }, [attempt, locale, configuredId])
  return <div className="googleControl">
    <div className="googleHost" ref={container} inert={!ready} aria-busy={!ready} hidden={!!message && !ready}/>
    {!ready && !message && <span className="googleLoading" role="status" aria-label={t('Loading Google sign-in…')}/>}
    {message && <small>{message} <button type="button" onClick={() => {
      setMessage('')
      setReady(false)
      retry(n => n + 1)
    }}>{t("Try again")}</button></small>}
  </div>
}
