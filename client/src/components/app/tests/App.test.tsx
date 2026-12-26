import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import type { ComponentProps } from 'react'
import type { CustomerAccount } from '../../account/CustomerAccount'
import type { CustomerCheckout } from '../../checkout/CustomerCheckout'
import type { ProductFilters } from '../../catalog/ProductFilters'
import App from '../App'
import { category, child, product } from '../../../../tests/fixtures'
vi.mock('../../account/CustomerAccount', () => ({
  CustomerAccount: ({ open, onUser, setOpen }: ComponentProps<typeof CustomerAccount>) =>
    open ? <button onClick={() => {
      onUser({ id: 1, email: 'buyer@example.test', name: 'Buyer' })
      setOpen(false)
    }}>Complete login</button> : null,
}))
vi.mock('../../checkout/CustomerCheckout', () => ({
  CustomerCheckout: ({ items, onOrdered, onSessionExpired }: ComponentProps<typeof CustomerCheckout>) => <>
    <button onClick={() => onOrdered(items.slice(0, 1))}>Submit first product</button>
    <button onClick={onSessionExpired}>Expire session</button>
  </>,
}))
vi.mock('../../home/Banners', () => ({Banners: () => null}))
vi.mock('../../catalog/CategoryTree', () => ({CategoryTree: () => null}))
vi.mock('../../catalog/ProductFilters', () => ({
  ProductFilters: ({ onApply }: ComponentProps<typeof ProductFilters>) =>
    <button onClick={() => onApply(item => item.stock > 0)}>Apply availability</button>,
}))

function catalogView(items = [product]) {
  return { categories: [category, child], featured: items, catalog: { items, total: items.length },
    suggestions: null, item: items[0] }
}

test('selects a debounced product suggestion and shows the high stock label', async () => {
  const item = { ...product, stock: 26 }
  vi.mocked(fetch).mockImplementation(async url => {
    const params = new URL(String(url), location.origin).searchParams
    const suggestions = params.get('suggest') === 'Test' ? { items: [item], total: 1 } : null
    return Response.json({ ...catalogView([item]), suggestions, item: params.has('detail') ? item : null })
  })
  const view = await render(<App/>)
  await view.getByRole('searchbox').fill('Test')
  await view.getByRole('button', { name: /Test laptop.*120/ }).click()
  await expect.element(view.getByRole('dialog').getByText('In stock')).toBeVisible()
  expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe('/api/products/view?detail=5')
})

test('escape dismisses suggestions and returning home clears the active search', async () => {
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView()))
  const view = await render(<App/>)
  const search = view.getByRole('searchbox')
  await search.fill('Lap')
  await expect.element(view.getByText(/Electronics › Laptops/)).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(search).toHaveAttribute('aria-expanded', 'false')
  await search.fill('Test')
  await userEvent.keyboard('{Enter}')
  await expect.element(view.getByRole('heading', { name: /Results for/ })).toBeVisible()
  await view.getByRole('button', { name: 'Catix home' }).click()
  await expect.element(search).toHaveValue('')
  await expect.element(view.getByRole('heading', { name: 'Featured products' })).toBeVisible()
})

test('exact category search opens the leaf and breadcrumbs navigate back to the full catalog', async () => {
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView()))
  const view = await render(<App/>)
  await expect.element(view.getByText(product.name)).toBeVisible()
  const search = view.getByRole('searchbox')
  await search.fill('LAPTOPS')
  await userEvent.keyboard('{Enter}')
  await expect.element(view.getByRole('combobox')).toBeVisible()
  await expect.element(search).toHaveValue('')
  await view.getByRole('button', { name: 'Electronics', exact: true }).click()
  await expect.element(view.getByRole('heading', { name: /Electronics/ })).toBeVisible()
  await view.getByRole('button', { name: 'All products', exact: true }).click()
  await expect.element(view.getByRole('heading', { name: /All products/ })).toBeVisible()
})

test('quick links skip missing categories and open their parent branch', async () => {
  const orphan = { ...product, id: 90, name: 'Orphan', categoryId: 99 }
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView([product, orphan])))
  const view = await render(<App/>)
  await expect.element(view.getByText(product.name)).toBeVisible()
  await expect.element(view.getByText('Orphan')).not.toBeInTheDocument()
  await view.getByRole('button', { name: /Electronics/ }).click()
  await expect.element(view.getByRole('heading', { name: /Electronics/ })).toBeVisible()
  expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe('/api/products/view?page=1&categoryId=1')
})

test('leaf pagination works in both directions and applying a filter resets the page', async () => {
  const items = Array.from({ length: 17 }, (_, id) => ({
    ...product, id: id + 1, name: 'Model ' + (id + 1), stock: id === 0 ? 0 : 1,
  }))
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView(items)))
  const view = await render(<App/>)
  await view.getByRole('button', { name: /Laptops/ }).click()
  const next = view.getByRole('button', { name: 'Next', exact: true })
  await next.click()
  await expect.element(view.getByText('Model 17', { exact: true })).toBeVisible()
  await view.getByRole('button', { name: 'Previous' }).click()
  await expect.element(view.getByText('Model 1', { exact: true })).toBeVisible()
  await next.click()
  await view.getByRole('button', { name: 'Apply availability' }).click()
  await expect.element(view.getByText('Model 2', { exact: true })).toBeVisible()
  await expect.element(view.getByText('Model 1', { exact: true })).not.toBeInTheDocument()
  await expect.element(next).not.toBeInTheDocument()
})

test('checkout removes only submitted lines and session loss keeps the remaining cart', async () => {
  const extra = { ...product, id: 8, name: 'Spare' }
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView([product, extra])))
  const view = await render(<App/>)
  const button = (name: string) => view.getByRole('button', { name, exact: true })
  await button('Add to cart: ' + product.name).click()
  await button('Add to cart: Spare').click()
  await button('Cart · 2').click()
  await button('Sign in to check out').click()
  await button('Close cart').click()
  await button('Complete login').click()
  await button('Cart · 2').click()
  await button('Submit first product').click()
  const dialog = view.getByRole('dialog')
  await expect.element(dialog.getByText('Spare')).toBeVisible()
  await expect.element(dialog.getByText(product.name)).not.toBeInTheDocument()
  await button('Expire session').click()
  await expect.element(dialog.getByRole('alert')).toHaveTextContent('Your session expired. Sign in again.')
  await expect.element(button('Sign in to check out')).toBeVisible()
  await expect.element(dialog.getByText('Spare')).toBeVisible()
})

test('retries a failed initial load and clears the error', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(catalogView()))
  const view = await render(<App/>)
  await view.getByRole('button', { name: 'Try again' }).click()
  await expect.element(view.getByText(product.name)).toBeVisible()
  await expect.element(view.getByRole('alert')).not.toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('keeps the current list on screen when an opened product disappears', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(catalogView()))
    .mockResolvedValueOnce(Response.json({ ...catalogView(), item: null }))
  const view = await render(<App/>)
  await view.getByText(product.name).click()
  const dialog = view.getByRole('dialog')
  await expect.element(dialog.getByRole('alert')).toHaveTextContent('Could not load product details.')
  await expect.element(dialog.getByRole('button', { name: 'Add to cart' })).not.toBeInTheDocument()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect.element(view.getByText(product.name)).toBeVisible()
})

test('an out-of-stock preview and its tile both prevent adding the item', async () => {
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView([{ ...product, stock: 0 }])))
  const view = await render(<App/>)
  await expect.element(view.getByRole('button', { name: /Add to cart:/ })).toBeDisabled()
  await view.getByText(product.name).click()
  const dialog = view.getByRole('dialog')
  await expect.element(dialog.getByText('Out of stock')).toBeVisible()
  await expect.element(dialog.getByRole('button', { name: 'Add to cart' })).toBeDisabled()
})

test('a slow refresh never overlaps another poll and is aborted on unmount', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(catalogView()))
      .mockImplementation(() => new Promise<Response>(() => {}))
    const view = await render(<App/>)
    await expect.element(view.getByText(product.name)).toBeVisible()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(fetch).toHaveBeenCalledTimes(2)
    const signal = vi.mocked(fetch).mock.calls[1][1]?.signal
    expect(signal?.aborted).toBe(false)
    await view.unmount()
    expect(signal?.aborted).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

test('a late response from the previous view cannot overwrite search results', async () => {
  let finish!: (result: Response) => void
  const slow = new Promise<Response>(resolve => { finish = resolve })
  vi.mocked(fetch).mockReturnValueOnce(slow).mockImplementation(async () => Response.json(catalogView([])))
  const view = await render(<App/>)
  await view.getByRole('searchbox').fill('missing')
  await view.getByRole('button', { name: 'Search', exact: true }).click()
  await expect.element(view.getByText('No products found.')).toBeVisible()
  finish(Response.json(catalogView()))
  await new Promise(resolve => requestAnimationFrame(resolve))
  await expect.element(view.getByText('No products found.')).toBeVisible()
  expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true)
})

test('language changes update navigation, store links and the document language', async () => {
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView()))
  const view = await render(<App/>)
  expect(view.container.querySelector('footer button[lang]')).toBeNull()
  await view.getByRole('button', { name: 'УКР', exact: true }).click()
  expect(document.documentElement.lang).toBe('uk')
  expect(view.container.querySelector('a[href="/privacy.html#uk"]')).not.toBeNull()
  await view.getByRole('button', { name: 'EN', exact: true }).click()
  expect(document.documentElement.lang).toBe('en')
  await expect.element(view.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy.html')
})

test('refreshes products every ten seconds and recovers from a failed refresh', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    let reads = 0
    vi.mocked(fetch).mockImplementation(async url => {
      expect(url).toBe('/api/products/view')
      reads++
      if (reads === 2) return new Response(null, { status: 503 })
      const item = reads === 1 ? product : { ...product, priceCents: 9500, stock: 0 }
      return Response.json(catalogView([item]))
    })
    const view = await render(<App/>)
    await expect.element(view.getByText('$120.00')).toBeVisible()
    await vi.advanceTimersByTimeAsync(9000)
    expect(reads).toBe(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(reads).toBe(2)
    await expect.element(view.getByText('$120.00')).toBeVisible()
    await vi.advanceTimersByTimeAsync(10_000)
    await expect.element(view.getByText('$95.00')).toBeVisible()
    await expect.element(view.getByRole('button', { name: 'Add to cart: ' + product.name })).toBeDisabled()
    await view.unmount()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(reads).toBe(3)
    expect(fetch).toHaveBeenCalledTimes(3)
  } finally {
    vi.useRealTimers()
  }
})

test('adding the last available unit closes the preview once and disables a second addition', async () => {
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView([{ ...product, stock: 1 }])))
  const view = await render(<App/>)
  const preview = view.getByRole('dialog')
  await view.getByRole('button', { name: product.name, exact: true }).click()
  await preview.getByRole('button', { name: 'Add to cart' }).click()
  await expect.element(preview).not.toBeInTheDocument()
  await expect.element(view.getByRole('button', { name: 'Cart · 1' })).toBeVisible()
  await view.getByRole('button', { name: product.name, exact: true }).click()
  await expect.element(preview.getByRole('button', { name: 'Add to cart' })).toBeDisabled()
})

test('opens a product preview, updates cart quantities and removes the last item', async () => {
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView()))
  const view = await render(<App/>)
  await view.getByRole('button',{name:product.name,exact:true}).click()
  const dialog = view.getByRole('dialog')
  await expect.element(dialog.getByText('Almost sold out')).toBeVisible()
  await dialog.getByRole('button',{name:'Add to cart'}).click()
  await expect.element(dialog).not.toBeInTheDocument()
  await view.getByRole('button',{name:'Cart · 1'}).click()
  await dialog.getByRole('button',{name:/Increase quantity/}).click()
  await expect.element(dialog.getByText('$240.00')).toBeVisible()
  await expect.element(dialog).toMatchScreenshot('cart')
  await dialog.getByRole('button',{name:/Decrease quantity/}).click()
  await dialog.getByRole('button',{name:/Decrease quantity/}).click()
  await expect.element(dialog.getByText(/Your cart is empty/)).toBeVisible()
})

test('refreshes the catalog and open product together in one request', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    const requests = vi.mocked(fetch)
    let item = product
    requests.mockImplementation(async url => {
      const detail = new URL(String(url), location.origin).searchParams.get('detail')
      return Response.json({ ...catalogView([item]), item: detail ? item : null })
    })
    const view = await render(<App/>)
    await view.getByRole('button', { name: 'All products →' }).click()
    await view.getByRole('button', { name: product.name, exact: true }).click()
    const dialog = view.getByRole('dialog')
    await expect.element(dialog.getByText('$120.00')).toBeVisible()
    requests.mockClear()
    item = { ...product, priceCents: 8700 }
    await vi.advanceTimersByTimeAsync(10_000)
    await expect.element(dialog.getByText('$87.00')).toBeVisible()
    expect(view.container.querySelector('.tile .price b')?.textContent).toBe('$87.00')
    expect(requests.mock.calls.map(([url]) => url)).toEqual(['/api/products/view?page=1&detail=5'])
    await view.unmount()
  } finally {
    vi.useRealTimers()
  }
})

test('selecting a suggested category clears the query and sorts all its products', async () => {
  const cheaper = {...product, id:8, name:'Budget laptop', priceCents:10000}
  vi.mocked(fetch).mockImplementation(async () => Response.json(catalogView([product, cheaper])))
  const view = await render(<App/>)
  await vi.waitFor(() => {
    expect(view.container.querySelectorAll('.suggestions .suggest')).toHaveLength(1)
  })
  const search = view.getByRole('searchbox')
  await search.fill('Lap')
  await view.getByRole('button',{name:/Electronics › Laptops/}).click()
  await expect.element(search).toHaveValue('')
  const sort = view.getByRole('combobox')
  await expect.element(sort).toBeVisible()
  await vi.waitFor(() => expect(view.container.querySelector('.product')?.textContent).toBe(cheaper.name))
  await sort.selectOptions('desc')
  await vi.waitFor(() => expect(view.container.querySelector('.product')?.textContent).toBe(product.name))
})
