import { t } from './language'
export type User = { id: number; name: string; email: string }
export class RegistrationRequired extends Error {}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api/customer/' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) {
    if (path === 'login' && res.status === 401) {
      const { code } = await res.json()
      if (code === 'REGISTRATION_REQUIRED') throw new RegistrationRequired()
      throw new Error(t('Check your password or sign in with Google.'))
    }
    if (path === 'google') {
      if (res.status === 409) throw new Error(t('This email is already registered. Sign in with your password.'))
      throw new Error(t('Google sign-in could not be verified. Please try again.'))
    }
    const messages: Record<number, string> = {
      400: t('Check the details you entered.'), 401: t('Check your email and password or sign in again.'),
      403: t('The store address does not match SHOP_ORIGIN. Open the configured store address.'),
      502: t('LiqPay did not confirm the payment. Check your order status before paying again.'),
      409: path === 'register' ? t('This email is already registered.') : t('Check product availability and order status.'),
      503: t('Add the LiqPay test keys to server/.env and restart the server.'),
    }
    throw new Error(messages[res.status] ?? t('Service temporarily unavailable. Please try again.'))
  }
  return res.json()
}
