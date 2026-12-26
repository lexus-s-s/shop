import { t } from '../../language'
import { useEffect, useRef, useState } from 'react'
import { api, paymentReturnRef, SessionExpired } from '../../customerApi'

type Order = { id: number; ref: string; cents: number; status: 'PENDING' | 'PAID' | 'FAILED' }
type Item = { productId: number; quantity: number }
type CheckoutProps = { items: Item[]; onOrdered: (submitted: Item[]) => void; onSessionExpired?: () => void }

type PaymentResult = Pick<Order, 'status'>

type Checkout = { data: string; signature: string }

function openLiqPay({ data, signature }: Checkout) {
  if (!data || !signature) throw new Error(t('Could not open LiqPay. Please try again.'))
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = 'https://www.liqpay.ua/api/3/checkout'
  form.acceptCharset = 'UTF-8'
  for (const [name, value] of Object.entries({ data, signature })) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = value
    form.append(input)
  }
  document.body.append(form)
  try { form.submit() }
  finally { form.remove() }
}

export function CustomerCheckout({ items, onOrdered, onSessionExpired }: CheckoutProps) {
  const [orders, setOrders] = useState<Order[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef({ cart: '', id: '' })
  const [returned] = useState(paymentReturnRef)
  const [checking, setChecking] = useState(!!returned)

  useEffect(() => {
    let active = true
    async function load() {
      if (returned) {
        await api('orders/' + returned + '/status', {})
        if (!active) return
        const url = new URL(location.href)
        url.searchParams.delete('payment')
        history.replaceState(history.state, '', url)
      }
      const historyRows = await api<Order[]>('orders')
      if (!active) return
      const current = historyRows.find(order => order.ref === returned)
      if (current?.status === 'PENDING') setError(t('Payment has not been confirmed yet. Check the status later.'))
      setOrders(current ? [current, ...historyRows.filter(order => order !== current)] : historyRows)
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
      }).finally(() => { if (active) setChecking(false) })
    })
    return () => { active = false }
  }, [onSessionExpired, returned])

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

  function pay(order: Order) {
    void run(async () => {
      const checkout = await api<Checkout>('orders/' + order.ref + '/checkout', {}).catch(error => {
        if (error instanceof TypeError || error instanceof SyntaxError || error?.name === 'AbortError') {
          throw new Error(t('Could not open LiqPay. Please try again.'))
        }
        throw error
      })
      openLiqPay(checkout)
    })
  }

  function checkStatus(order: Order) {
    void run(async () => {
      const { status } = await api<PaymentResult>('orders/' + order.ref + '/status', {})
      setOrders(previous => previous.map(o => o.ref === order.ref ? { ...o, status } : o))
      if (status === 'PENDING') setError(t('Payment has not been confirmed yet. Check the status later.'))
    })
  }

  return <section className="customerArea">
      <p><img src="/liqpay.svg" alt="LiqPay" width="88"/> · {t('Test checkout — no real charge')}</p>
      {checking && <p role="status">{t('Checking payment status…')}</p>}
      {items.length > 0 && <button type="button" className="primary" disabled={busy} onClick={createOrder}>{t("Place order")}</button>}
      {orders.length > 0 && <h3>{t("My orders")}</h3>}
      {orders.some(o => o.status === 'PENDING') && <p className="checkoutHint">
        {t('LiqPay opens in this tab. Use only ')}<a href="https://www.liqpay.ua/doc/api/testing" target="_blank" rel="noopener noreferrer">{t('test cards')}</a>.
      </p>}
      {orders.map(o => <div className="orderRow" key={o.id}>
        <strong>{t("Order #")}{o.id} · ${(o.cents / 100).toFixed(2)}</strong>
        <p>{{ PAID: t('Test payment confirmed'), FAILED: t('Payment declined'), PENDING: t('Awaiting payment') }[o.status]}</p>
        {o.status === 'PENDING' && <>
          <button type="button" className="primary" disabled={busy} onClick={() => pay(o)}>
            {t("Pay")} {(o.cents / 100).toFixed(2)} USD · LiqPay Sandbox
          </button>
          <button type="button" disabled={busy} onClick={() => checkStatus(o)}>{t("Check status")}</button>
        </>}
      </div>)}
    {error && <p role="alert">{error}</p>}
  </section>
}
