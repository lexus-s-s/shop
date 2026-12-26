import { t } from '../../language'
import { useEffect, useRef, useState } from 'react'
import { api, SessionExpired } from '../../customerApi'

type Order = { id: number; ref: string; cents: number; status: 'PENDING' | 'PAID' | 'FAILED' }
type Item = { productId: number; quantity: number }
type CheckoutProps = { items: Item[]; onOrdered: (submitted: Item[]) => void; onSessionExpired?: () => void }

type PaymentResult = Pick<Order, 'status'>

async function submitPayment(ref: string) {
  const path = 'orders/' + ref
  try {
    return await api<PaymentResult>(path + '/sandbox-pay', {})
  } catch (error) {
    if (!(error instanceof TypeError || error instanceof SyntaxError ||
      (error instanceof DOMException && error.name === 'AbortError'))) throw error
    // The provider may already have received the payment. Only read its status.
    try {
      const result = await api<PaymentResult>(path + '/status', {})
      if (result.status !== 'PENDING') return result
    } catch (statusError) {
      if (statusError instanceof SessionExpired) throw statusError
    }
    throw new Error(t('Payment request interrupted. Check the order status before trying again.'))
  }
}

export function CustomerCheckout({ items, onOrdered, onSessionExpired }: CheckoutProps) {
  const [orders, setOrders] = useState<Order[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef({ cart: '', id: '' })
  const returned = useRef(new URLSearchParams(location.search).get('payment'))

  useEffect(() => {
    let active = true
    async function load() {
      const ref = returned.current
      if (ref && /^volt-\d+-[\da-f-]{36}$/.test(ref)) {
        await api('orders/' + ref + '/status', {})
        if (active) {
          returned.current = null
          const url = new URL(location.href)
          url.searchParams.delete('payment')
          history.replaceState(null, '', url)
        }
      }
      const historyRows = await api<Order[]>('orders')
      if (active) setOrders(historyRows)
    }
    queueMicrotask(() => {
      if (!active) return
      load().catch(async error => {
        if (!active) return
        if (error instanceof SessionExpired) return onSessionExpired?.()
        setError(t('Could not refresh the order status. Please check again.'))
        try {
          const rows = await api<Order[]>('orders')
          if (active) setOrders(rows)
        } catch (retryError) {
          if (active && retryError instanceof SessionExpired) onSessionExpired?.()
        }
      })
    })
    return () => { active = false }
  }, [onSessionExpired])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action() }
    catch (e) {
      if (e instanceof SessionExpired) onSessionExpired?.()
      else setError(e instanceof Error ? e.message : t('Could not complete the request.'))
    }
    finally { setBusy(false) }
  }

  function createOrder() {
    void run(async () => {
      const cart = JSON.stringify(items)
      if (attempt.current.cart !== cart) attempt.current = { cart, id: crypto.randomUUID() }
      const order = await api<Order>('orders', { items, requestId: attempt.current.id })
      setOrders(previous => [order, ...previous.filter(o => o.ref !== order.ref)])
      attempt.current.cart = ''
      onOrdered(items)
    })
  }

  function updatePayment(order: Order, operation: 'status' | 'sandbox-pay') {
    void run(async () => {
      const { status } = operation === 'sandbox-pay'
        ? await submitPayment(order.ref)
        : await api<PaymentResult>('orders/' + order.ref + '/status', {})
      setOrders(previous => previous.map(o => o.ref === order.ref ? { ...o, status } : o))
      if (status === 'PENDING') setError(t('Payment has not been confirmed yet. Check the status later.'))
    })
  }

  return <section className="customerArea">
      <p><img src="/liqpay.svg" alt="LiqPay" width="88"/> · {t('Test checkout — no real charge')}</p>
      {items.length > 0 && <button type="button" className="primary" disabled={busy} onClick={createOrder}>{t("Place order")}</button>}
      {orders.length > 0 && <h3>{t("My orders")}</h3>}
      {orders.map(o => <div className="orderRow" key={o.id}>
        <strong>{t("Order #")}{o.id} · ${(o.cents / 100).toFixed(2)}</strong>
        <p>{{ PAID: t('Test payment confirmed'), FAILED: t('Payment declined'), PENDING: t('Awaiting payment') }[o.status]}</p>
        {o.status === 'PENDING' && <>
          <button type="button" className="primary" disabled={busy} onClick={() => updatePayment(o, 'sandbox-pay')}>
            {t("Pay")} {(o.cents / 100).toFixed(2)} USD · LiqPay Sandbox
          </button>
          <button type="button" disabled={busy} onClick={() => updatePayment(o, 'status')}>{t("Check status")}</button>
        </>}
      </div>)}
    {error && <p role="alert">{error}</p>}
  </section>
}
