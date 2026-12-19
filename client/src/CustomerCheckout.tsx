import { useEffect, useRef, useState } from 'react'
import { api } from './customerApi'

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
        setError('Не удалось обновить статус. Проверьте заказ повторно.')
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
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось выполнить запрос.') }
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
      if (status === 'PENDING') setError('Оплата пока не подтверждена. Проверьте статус позже.')
    })
  }

  return <section className="customerArea">
      {items.length > 0 && <button className="primary" disabled={busy} onClick={createOrder}>Оформить заказ</button>}
      {orders.length > 0 && <h3>Мои заказы</h3>}
      {orders.map(o => <div className="orderRow" key={o.id}>
        <strong>Заказ №{o.id} · ${(o.cents / 100).toFixed(2)}</strong>
        <p>{{ PAID: 'Тестовая оплата подтверждена', FAILED: 'Оплата отклонена', PENDING: 'Ожидает оплаты' }[o.status]}</p>
        {o.status === 'PENDING' && <>
          <button className="primary" disabled={busy} onClick={() => updatePayment(o, 'sandbox-pay')}>
            Оплатить {(o.cents / 100).toFixed(2)} USD · LiqPay Test
          </button>
          <button disabled={busy} onClick={() => updatePayment(o, 'status')}>Проверить статус</button>
        </>}
      </div>)}
    {error && <p role="alert">{error}</p>}
  </section>
}
