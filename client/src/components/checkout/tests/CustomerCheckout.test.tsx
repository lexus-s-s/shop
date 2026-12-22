import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { CustomerCheckout } from '../CustomerCheckout'
import { api } from '../../../customerApi'
vi.mock('../../../customerApi', { spy: true })

test('places an order and displays the simulated payment result', async () => {
  const items = [{productId:4, quantity:2}]
  const order = {id:7, ref:'demo-order', cents:2400, status:'PENDING'}
  vi.mocked(api).mockResolvedValueOnce([]).mockResolvedValueOnce(order).mockResolvedValueOnce({status:'PAID'})
  const ordered = vi.fn()
  const view = await render(<CustomerCheckout items={items} onOrdered={ordered}/>)
  await view.getByRole('button',{name:'Place order'}).click()
  expect(ordered).toHaveBeenCalledWith(items)
  await expect.element(view.getByText('Awaiting payment')).toBeVisible()
  await expect.element(view.getByText(/Order #7/)).toMatchScreenshot('order-total')
  await view.getByRole('button',{name:/Pay 24/}).click()
  await expect.element(view.getByText('Test payment confirmed')).toBeVisible()
  expect(api).toHaveBeenCalledWith('orders/demo-order/sandbox-pay',{})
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
