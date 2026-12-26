import { beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { CustomerCheckout } from '../CustomerCheckout'
import { api, SessionExpired } from '../../../customerApi'
vi.mock('../../../customerApi', { spy: true })

beforeEach(() => {
  vi.mocked(api).mockReset()
})

const pending = { id: 3, ref: 'volt-7-00000000-0000-4000-8000-000000000003', cents: 890, status: 'PENDING' }

test.each([new TypeError('Failed to fetch'), new DOMException('Cancelled', 'AbortError'), new SyntaxError('Incomplete JSON')])(
  'an interrupted checkout leaves the order pending (%s)', async error => {
    vi.mocked(api).mockResolvedValueOnce([pending]).mockRejectedValueOnce(error)
    const view = await render(<CustomerCheckout items={[]} onOrdered={vi.fn()}/>)
    await view.getByRole('button', { name: /Pay 8/ }).click()
    await expect.element(view.getByRole('alert')).toHaveTextContent('Could not open LiqPay. Please try again.')
    await expect.element(view.getByText('Awaiting payment')).toBeVisible()
    expect(vi.mocked(api).mock.calls).toEqual([['orders'], ['orders/' + pending.ref + '/checkout', {}]])
  },
)

test('an incomplete checkout signature cannot submit the form', async () => {
  vi.mocked(api).mockResolvedValueOnce([pending]).mockResolvedValueOnce({ data: 'unsigned' })
  const view = await render(<CustomerCheckout items={[]} onOrdered={vi.fn()}/>)
  await view.getByRole('button', { name: /Pay 8/ }).click()
  await expect.element(view.getByRole('alert')).toHaveTextContent('Could not open LiqPay. Please try again.')
  await expect.element(view.getByText('Awaiting payment')).toBeVisible()
})

test('an expired session stops history loading without retrying', async () => {
  vi.mocked(api).mockRejectedValueOnce(new SessionExpired())
  const expire = vi.fn()
  await render(<CustomerCheckout items={[]} onOrdered={vi.fn()} onSessionExpired={expire}/>)
  await vi.waitFor(() => expect(expire).toHaveBeenCalledOnce())
  expect(api).toHaveBeenCalledExactlyOnceWith('orders')
})

test('expires the session if the fallback history request is unauthorized', async () => {
  vi.mocked(api).mockRejectedValueOnce(new Error('Unavailable')).mockRejectedValueOnce(new SessionExpired())
  const expire = vi.fn()
  await render(<CustomerCheckout items={[]} onOrdered={vi.fn()} onSessionExpired={expire}/>)
  await vi.waitFor(() => expect(expire).toHaveBeenCalledOnce())
  expect(api).toHaveBeenCalledTimes(2)
})

test('an order submission rejected by the session guard never consumes the cart', async () => {
  vi.mocked(api).mockResolvedValueOnce([]).mockRejectedValueOnce(new SessionExpired())
  const expire = vi.fn()
  const ordered = vi.fn()
  const view = await render(<CustomerCheckout items={[{ productId: 1, quantity: 1 }]}
    onOrdered={ordered} onSessionExpired={expire}/>)
  await view.getByRole('button', { name: 'Place order' }).click()
  await vi.waitFor(() => expect(expire).toHaveBeenCalledOnce())
  expect(ordered).not.toHaveBeenCalled()
})

test('session loss during payment status lookup is reported to the account owner', async () => {
  vi.mocked(api).mockResolvedValueOnce([pending]).mockRejectedValueOnce(new SessionExpired())
  const expire = vi.fn()
  const view = await render(<CustomerCheckout items={[]} onOrdered={vi.fn()} onSessionExpired={expire}/>)
  await view.getByRole('button', { name: 'Check status' }).click()
  await vi.waitFor(() => expect(expire).toHaveBeenCalledOnce())
  expect(api).toHaveBeenLastCalledWith('orders/' + pending.ref + '/status', {})
})

test('retries an interrupted order with the original request id', async () => {
  vi.mocked(api).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(pending)
  const ordered = vi.fn()
  const items = [{ productId: 5, quantity: 1 }]
  const view = await render(<CustomerCheckout items={items} onOrdered={ordered}/>)
  const place = view.getByRole('button', { name: 'Place order' })
  await place.click()
  await expect.element(view.getByRole('alert')).toHaveTextContent('Offline')
  expect(ordered).not.toHaveBeenCalled()
  await place.click()
  await vi.waitFor(() => expect(ordered).toHaveBeenCalledExactlyOnceWith(items))
  const [, first, retry] = vi.mocked(api).mock.calls
  expect(first).toEqual(['orders', { items, requestId: expect.any(String) }])
  expect(retry).toEqual(first)
})

test('changed quantities start a new order attempt after failure', async () => {
  vi.mocked(api).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(pending)
  const order = (quantity: number) => <CustomerCheckout items={[{ productId: 5, quantity }]} onOrdered={vi.fn()}/>
  const view = await render(order(1))
  const place = view.getByRole('button', { name: 'Place order' })
  await place.click()
  await expect.element(view.getByRole('alert')).toBeVisible()
  await view.rerender(order(2))
  await place.click()
  await expect.element(view.getByText('Awaiting payment')).toBeVisible()
  const [, first, second] = vi.mocked(api).mock.calls
  expect(second[1]).toMatchObject({ items: [{ productId: 5, quantity: 2 }] })
  expect(second[1]).not.toMatchObject({ requestId: (first[1] as { requestId: string }).requestId })
})

test('pending status allows another check, declined orders stop offering payment', async () => {
  vi.mocked(api).mockResolvedValueOnce([pending]).mockResolvedValueOnce({ status: 'PENDING' })
    .mockResolvedValueOnce({ status: 'FAILED' })
  const view = await render(<CustomerCheckout items={[]} onOrdered={vi.fn()}/>)
  const check = view.getByRole('button', { name: 'Check status' })
  await check.click()
  await expect.element(view.getByRole('alert')).toHaveTextContent('Payment has not been confirmed yet. Check the status later.')
  await check.click()
  await expect.element(view.getByText('Payment declined')).toBeVisible()
  await expect.element(check).not.toBeInTheDocument()
  await expect.element(view.getByRole('button', { name: /Pay 8/ })).not.toBeInTheDocument()
})

test('a payment return checks status before history and removes only the payment parameter', async () => {
  const original = location.href
  const url = new URL(original)
  url.searchParams.set('payment', pending.ref)
  history.replaceState(history.state, '', url)
  try {
    vi.mocked(api).mockResolvedValueOnce({ status: 'PAID' }).mockResolvedValueOnce([{ ...pending, status: 'PAID' }])
    const view = await render(<CustomerCheckout items={[]} onOrdered={vi.fn()}/>)
    await expect.element(view.getByText('Test payment confirmed')).toBeVisible()
    expect(vi.mocked(api).mock.calls).toEqual([['orders/' + pending.ref + '/status', {}], ['orders']])
    expect(location.href).toBe(original)
  } finally {
    history.replaceState(history.state, '', original)
  }
})

test('history is retried after a failed load and the buyer sees a warning', async () => {
  vi.mocked(api).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce([pending])
  const view = await render(<CustomerCheckout items={[]} onOrdered={vi.fn()}/>)
  await expect.element(view.getByRole('alert')).toHaveTextContent('Could not refresh the order status. Please check again.')
  await expect.element(view.getByText('Awaiting payment')).toBeVisible()
  expect(vi.mocked(api).mock.calls).toEqual([['orders'], ['orders']])
})

test('places an order and posts only the signed fields to hosted checkout', async () => {
  const items = [{productId:4, quantity:2}]
  const order = {id:7, ref:'demo-order', cents:2400, status:'PENDING'}
  const fields = { data: 'a+b/=', signature: 'signature', action: 'https://example.test' }
  vi.mocked(api).mockResolvedValueOnce([]).mockResolvedValueOnce(order).mockResolvedValueOnce(fields)
  const ordered = vi.fn()
  const view = await render(<CustomerCheckout items={items} onOrdered={ordered}/>)
  await view.getByRole('button',{name:'Place order'}).click()
  expect(ordered).toHaveBeenCalledWith(items)
  await expect.element(view.getByText('Awaiting payment')).toBeVisible()
  await expect.element(view.getByText(/Order #7/)).toMatchScreenshot('order-total')
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
  try {
    await view.getByRole('button',{name:/Pay 24/}).click()
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce())
    const form = submit.mock.contexts[0] as HTMLFormElement
    expect(form.action).toBe('https://www.liqpay.ua/api/3/checkout')
    expect(form.method).toBe('post')
    expect(Object.fromEntries(new FormData(form))).toEqual({ data: fields.data, signature: fields.signature })
    await expect.element(view.getByText('Awaiting payment')).toBeVisible()
    expect(api).toHaveBeenCalledWith('orders/demo-order/checkout',{})
  } finally {
    submit.mockRestore()
  }
})

test('keeps an unpaid order available for retry after a payment error', async () => {
  vi.mocked(api).mockResolvedValueOnce([{id:1,ref:'retry',cents:900,status:'PENDING'}])
    .mockRejectedValueOnce(new Error('Payment unavailable'))
    .mockResolvedValueOnce({status:'PAID'})
  const view = await render(<CustomerCheckout items={[]} onOrdered={vi.fn()}/>)
  await view.getByRole('button',{name:/Pay 9/}).click()
  await expect.element(view.getByRole('alert')).toHaveTextContent('Payment unavailable')
  await view.getByRole('button',{name:'Check status'}).click()
  await expect.element(view.getByText('Test payment confirmed')).toBeVisible()
  await expect.element(view.getByRole('alert')).not.toBeInTheDocument()
})
