import { t } from '../../language'
import { useEffect, useRef, useState } from 'react'
import { api } from '../../customerApi'

type Order = { id: number; ref: string; cents: number; status: 'PENDING' | 'PAID' | 'FAILED' }
type Item = { productId: number; quantity: number }
type CheckoutProps = { items: Item[]; onOrdered: (submitted: Item[]) => void }

export function CustomerCheckout({ items, onOrdered }: CheckoutProps) {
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
      load().catch(() => {
        if (!active) return
        setError(t('Could not refresh the order status. Please check again.'))
        api<Order[]>('orders').then(rows => { if (active) setOrders(rows) }).catch(() => {})
      })
    })
    return () => { active = false }
  }, [])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action() }
    catch (e) { setError(e instanceof Error ? e.message : t('Could not complete the request.')) }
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
      const { status } = await api<Pick<Order, 'status'>>('orders/' + order.ref + '/' + operation, {})
      setOrders(previous => previous.map(o => o.ref === order.ref ? { ...o, status } : o))
      if (status === 'PENDING') setError(t('Payment has not been confirmed yet. Check the status later.'))
    })
  }

  return <section className="customerArea">
      <p><img src="/liqpay.svg" alt="LiqPay" width="88"/> · {t('Test checkout — no real charge')}</p>
      {items.length > 0 && <button className="primary" disabled={busy} onClick={createOrder}>{t("Place order")}</button>}
      {orders.length > 0 && <h3>{t("My orders")}</h3>}
      {orders.map(o => <div className="orderRow" key={o.id}>
        <strong>{t("Order #")}{o.id} · ${(o.cents / 100).toFixed(2)}</strong>
        <p>{{ PAID: t('Test payment confirmed'), FAILED: t('Payment declined'), PENDING: t('Awaiting payment') }[o.status]}</p>
        {o.status === 'PENDING' && <>
          <button className="primary" disabled={busy} onClick={() => updatePayment(o, 'sandbox-pay')}>
            {t("Pay")} {(o.cents / 100).toFixed(2)} USD · LiqPay Sandbox
          </button>
          <button disabled={busy} onClick={() => updatePayment(o, 'status')}>{t("Check status")}</button>
        </>}
      </div>)}
    {error && <p role="alert">{error}</p>}
  </section>
}
