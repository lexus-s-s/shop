import { t } from './language'
export type User = { id: number; name: string; email: string; role?: 'CUSTOMER' | 'DEMO' }
export class SessionExpired extends Error {}

export function paymentReturnRef() {
  const ref = new URLSearchParams(location.search).get('payment')
  return ref && /^volt-\d+-[\da-f-]{36}$/.test(ref) ? ref : null
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const options: RequestInit = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }
  const res = await fetch('/api/customer/' + path, options)
  if (!res.ok) {
    if (res.status === 401 && (path === 'orders' || path.startsWith('orders/'))) {
      throw new SessionExpired(t('Your session expired. Sign in again.'))
    }
    if (res.status === 429) throw new Error(t('Too many requests. Please try again later.'))
    if (path === 'login' && res.status === 401) throw new Error(t('Check your email and password or sign in with Google.'))
    if (path === 'google') {
      if (res.status === 409) throw new Error(t('This email is already registered. Sign in with your password.'))
      throw new Error(t('Google sign-in could not be verified. Please try again.'))
    }
    const messages: Record<number, string> = {
      400: t('Check the details you entered.'), 401: t('Check your email and password or sign in again.'),
      403: t('Access denied. Open the store homepage and try again.'),
      502: t('LiqPay did not confirm the payment. Check your order status before paying again.'),
      409: path === 'register' ? t('This email is already registered.') : t('Check product availability and order status.'),
    }
    throw new Error(messages[res.status] ?? t('Service temporarily unavailable. Please try again.'))
  }
  return res.json()
}
