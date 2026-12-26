import { describe, expect, test, vi } from 'vitest'
import { api, SessionExpired, type User } from '../customerApi'

const user: User = { id: 7, name: 'Demo Buyer', email: 'buyer@example.test' }

describe('customerApi', () => {
  test('the payment POST may finish during page navigation and is restricted to the store origin', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ status: 'PAID' }))
    await api('orders/demo/sandbox-pay', {})
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/customer/orders/demo/sandbox-pay', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      mode: 'same-origin', cache: 'no-store', keepalive: true,
    })
  })

  test.each(['orders', 'orders/demo/status'])('signals an expired session on %s without parsing a body', async path => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(api(path)).rejects.toBeInstanceOf(SessionExpired)
  })

  test('returns the current user from a successful GET request', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(user))

    await expect(api<User>('me')).resolves.toEqual(user)
    expect(fetch).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledWith('/api/customer/me', {})
  })

  test('sends login credentials as JSON with POST', async () => {
    const credentials = { email: user.email, password: 'test-password' }
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(user))

    await expect(api<User>('login', credentials)).resolves.toEqual(user)
    expect(fetch).toHaveBeenCalledWith('/api/customer/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials),
    })
  })

  test.each([
    [500, 'Service temporarily unavailable. Please try again.'],
    [502, 'LiqPay did not confirm the payment. Check your order status before paying again.'],
    [503, 'Service temporarily unavailable. Please try again.'],
  ])('reports the appropriate message for HTTP %i', async (status, message) => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status }))

    await expect(api('me')).rejects.toThrow(message)
  })

  test('propagates a network error without treating it as a successful response', async () => {
    const error = new TypeError('Failed to fetch')
    vi.mocked(fetch).mockRejectedValueOnce(error)

    await expect(api('me')).rejects.toBe(error)
  })

  test('returns null when there is no authenticated user', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(null))

    await expect(api<User | null>('me')).resolves.toBeNull()
  })

  test('rejects a successful response with an empty JSON body', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 200 }))

    await expect(api<User>('me')).rejects.toBeInstanceOf(SyntaxError)
  })

  test('reports missing required request data rejected by the server', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 400 }))

    await expect(api('login', { email: user.email })).rejects.toThrow('Check the details you entered.')
  })

  test.each(['REGISTRATION_REQUIRED', 'INVALID_CREDENTIALS', undefined])('uses a generic login error for %s', async code => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ code }, { status: 401 }))
    await expect(api('login', {})).rejects.toThrow('Check your email and password or sign in with Google.')
  })

  test.each([
    ['google', 429, 'Too many requests. Please try again later.'],
    ['orders', 429, 'Too many requests. Please try again later.'],
    ['google', 409, 'This email is already registered. Sign in with your password.'],
    ['google', 401, 'Google sign-in could not be verified. Please try again.'],
    ['register', 409, 'This email is already registered.'],
    ['orders', 409, 'Check product availability and order status.'],
    ['me', 401, 'Check your email and password or sign in again.'],
    ['me', 403, 'Access denied. Open the store homepage and try again.'],
  ])('handles %s HTTP %i', async (path, status, message) => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status }))

    await expect(api(path)).rejects.toThrow(message)
  })
})
