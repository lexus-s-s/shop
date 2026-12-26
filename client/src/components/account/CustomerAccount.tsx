import { language, t } from '../../language'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { GoogleSignIn } from './GoogleSignIn'
import { api, type User } from '../../customerApi'
import './CustomerAccount.css'

type AccountProps = {
  user: User | null
  onUser: (user: User | null) => void
  open: boolean
  setOpen: (open: boolean) => void
}

function AuthDialog({ onSuccess, onDismiss }: { onSuccess: (user: User) => void; onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [register, setRegister] = useState(false)
  const [config, setConfig] = useState<{ demoEnabled: boolean; clientId?: string | null }>()
  const [error, setError] = useState(() => {
    if (location.hash === '#google=taken') return t('This email is already registered. Sign in with your password.')
    if (location.hash === '#google=failed') return t('Google sign-in could not be verified. Please try again.')
    return ''
  })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (/^#google=(failed|taken)$/.test(location.hash)) {
      history.replaceState(history.state, '', location.pathname + location.search)
    }
    dialog.current?.showModal()
    const controller = new AbortController()
    fetch('/api/customer/config', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Configuration unavailable')
        return response.json()
      })
      .then(setConfig)
      .catch(() => {
        if (!controller.signal.aborted) setConfig({ demoEnabled: false })
      })
    return () => controller.abort()
  }, [])

  async function authenticate(method: 'login' | 'register' | 'google' | 'demo', body: object) {
    if (busy || !dialog.current?.open) return
    setBusy(true)
    setError('')
    try {
      const user = await api<User>(method, body)
      dialog.current?.close()
      onSuccess(user)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Sign-in failed.'))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    void authenticate(register ? 'register' : 'login', data)
  }

  return (
    <dialog ref={dialog} className="authDialog" aria-labelledby="authTitle" onClose={onDismiss}
      onCancel={event => { if (busy) event.preventDefault() }}
      onClick={event => { if (!busy && event.target === event.currentTarget) dialog.current?.close() }}>
      <div className="authContent">
        <button className="dismissAuth" disabled={busy} aria-label={t("Close")} onClick={() => dialog.current?.close()}>×</button>
        <h2 id="authTitle">{register ? t('Create an account') : t('Sign in')}</h2>
        {config?.demoEnabled && !register && <div className="demoAccess">
          <button type="button" disabled={busy} onClick={() => void authenticate('demo', {})}>
            {t('Try demo account')}
          </button>
          <small>{t('No registration. Test payments only.')}</small>
        </div>}
        <form onSubmit={submit}>
          <label>{t("Email")}
            <input type="email" name="email" autoComplete="username" placeholder="name@example.com"
              required maxLength={254} readOnly={busy}/>
          </label>
          <label>{t("Password")}
            <input type="password" name="password" required minLength={10} maxLength={128} readOnly={busy}
              autoComplete={register ? 'new-password' : 'current-password'} placeholder={t("At least 10 characters")}/>
          </label>
          {error && <div role="alert">{error}</div>}
          <button className="primary" disabled={busy}>{register ? t('Create account') : t('Sign in')}</button>
        </form>
        <button className="switchAuth" disabled={busy} onClick={() => {
          setRegister(!register)
          setError('')
        }}>{register ? t('Already have an account? Sign in') : t('Create an account')}</button>
        {config?.clientId !== null && <div className="googleLabel">{t("or continue with Google")}</div>}
        {config?.clientId !== null && <div className="googleButton" inert={busy}>
          {config && <GoogleSignIn clientId={config.clientId} onCredential={credential => void authenticate('google', { credential })}/>}
        </div>}
        <p><a href={language === 'uk' ? '/privacy.html#uk' : '/privacy.html'}>{t("Privacy Policy")}</a> · <a href={language === 'uk' ? '/terms.html#uk' : '/terms.html'}>{t("Terms of Service")}</a></p>
      </div>
    </dialog>
  )
}

export function CustomerAccount({ user, onUser, open, setOpen }: AccountProps) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    let active = true
    queueMicrotask(async () => {
      if (!active) return
      try {
        const session = await api<User | null>('me')
        if (active) onUser(session)
      } catch {
        if (active) setError(t('Could not check your sign-in status.'))
      } finally {
        if (active) setLoading(false)
      }
    })
    return () => { active = false }
  }, [onUser])

  async function signOut() {
    setLeaving(true)
    try {
      await api('logout', {})
      onUser(null)
      setError('')
    } catch {
      setError(t('Could not sign out. Please try again.'))
    } finally {
      setLeaving(false)
    }
  }

  if (user) {
    const initials = user.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()
    return <div className="account">
      <button className="avatar signedIn" popoverTarget="accountMenu" aria-label={t('Profile for ') + user.name}>
        {initials || user.email[0].toUpperCase()}
      </button>
      <div id="accountMenu" popover="auto">
        <strong>{user.name}</strong>
        <div>{user.role === 'DEMO' ? t('Demo session · 1 hour') : user.email}</div>
        <button disabled={leaving} onClick={signOut}>{t("Sign out")}</button>
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  }

  return <div className="account">
    {error && <small role="alert">{error}</small>}
    <button className="avatar" aria-label={t("Sign in to your account")} aria-haspopup="dialog"
      disabled={loading} onClick={() => setOpen(true)}><span aria-hidden="true"/></button>
    {open && !loading && <AuthDialog onDismiss={() => setOpen(false)} onSuccess={buyer => {
      setOpen(false)
      setError('')
      onUser(buyer)
    }}/>}
  </div>
}
