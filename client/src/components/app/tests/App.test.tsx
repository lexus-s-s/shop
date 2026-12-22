import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import App from '../App'
import { category, child, product } from '../../../../tests/fixtures'
vi.mock('../../account/CustomerAccount', () => ({CustomerAccount: () => null}))
vi.mock('../../home/Banners', () => ({Banners: () => null}))
vi.mock('../../catalog/CategoryTree', () => ({CategoryTree: () => null}))
vi.mock('../../catalog/ProductFilters', () => ({ProductFilters: () => null}))

test('opens a product preview, updates cart quantities and removes the last item', async () => {
  vi.mocked(fetch).mockImplementation(async url => {
    if (url === '/api/categories') return Response.json([category,child])
    if (url === '/api/products/5') return Response.json(product)
    return Response.json({items:[product],total:1})
  })
  const view = await render(<App/>)
  await view.getByRole('button',{name:product.name,exact:true}).click()
  const dialog = view.getByRole('dialog')
  await expect.element(dialog.getByText('Almost sold out')).toBeVisible()
  await dialog.getByRole('button',{name:'Add to cart'}).click()
  await dialog.getByRole('button',{name:'Close'}).click()
  await view.getByRole('button',{name:'Cart · 1'}).click()
  await dialog.getByRole('button',{name:/Increase quantity/}).click()
  await expect.element(dialog.getByText('$240.00')).toBeVisible()
  await expect.element(dialog).toMatchScreenshot('cart')
  await dialog.getByRole('button',{name:/Decrease quantity/}).click()
  await dialog.getByRole('button',{name:/Decrease quantity/}).click()
  await expect.element(dialog.getByText(/Your cart is empty/)).toBeVisible()
})

test('selecting a suggested category clears the query and sorts all its products', async () => {
  const cheaper = {...product, id:8, name:'Budget laptop', priceCents:10000}
  vi.mocked(fetch).mockImplementation(async url => {
    if (url === '/api/categories') return Response.json([category, child])
    return Response.json({items:[product, cheaper], total:2})
  })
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
