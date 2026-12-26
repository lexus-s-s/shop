import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { ProductFilters } from '../ProductFilters'
import { product } from '../../../../tests/fixtures'

test('combines price and availability, validates ranges and clears applied filters', async () => {
  const apply = vi.fn()
  const view = await render(<ProductFilters slug="laptops" items={[product]} onApply={apply}/>)
  await expect.element(view.getByRole('complementary')).toMatchScreenshot('laptop-filters')
  await view.getByLabelText('Min', {exact:true}).fill('100')
  await view.getByLabelText('Max', {exact:true}).fill('50')
  await view.getByRole('button', {name:'Apply'}).click()
  await expect.element(view.getByRole('alert')).toBeVisible()
  expect(apply).not.toHaveBeenCalled()
  await view.getByLabelText('Max', {exact:true}).fill('120')
  await view.getByLabelText('In stock only').click()
  await view.getByRole('button', {name:'Apply'}).click()
  const filter = apply.mock.lastCall![0]
  expect(filter(product)).toBe(true)
  expect(filter({...product, stock:0})).toBe(false)
  expect(filter({...product, priceCents:12001})).toBe(false)
  await view.getByRole('button', {name:'Reset'}).click()
  expect(apply).toHaveBeenLastCalledWith(null)
})

test('combines alternative brands with a required display feature', async () => {
  const apply = vi.fn()
  const dell = { ...product, id: 8, description: 'Dell touchscreen' }
  const view = await render(<ProductFilters slug="laptops" items={[product, dell]} onApply={apply}/>)
  await view.getByRole('checkbox', { name: /Dell/ }).click()
  await view.getByRole('checkbox', { name: /Asus/ }).click()
  await view.getByRole('checkbox', { name: /Dual screens/ }).click()
  await view.getByRole('button', { name: 'Apply' }).click()
  const matches = apply.mock.lastCall![0]
  expect(matches(product)).toBe(true)
  expect(matches(dell)).toBe(false)
  expect(matches({ ...dell, description: 'Dell dual screen' })).toBe(true)
  expect(matches({ ...dell, description: 'Apple dual screen' })).toBe(false)
})

test('a minimum price in cents is inclusive and allows an open upper bound', async () => {
  const apply = vi.fn()
  const view = await render(<ProductFilters slug="books" items={[product]} onApply={apply}/>)
  await view.getByLabelText('Min', { exact: true }).fill('19.99')
  await view.getByRole('button', { name: 'Apply' }).click()
  const matches = apply.mock.lastCall![0]
  expect(matches({ ...product, priceCents: 1998 })).toBe(false)
  expect(matches({ ...product, priceCents: 1999 })).toBe(true)
  expect(matches(product)).toBe(true)
})

test('hides absent attributes and restores the full list on empty apply', async () => {
  const apply = vi.fn()
  const view = await render(<ProductFilters slug="laptops" items={[product]} onApply={apply}/>)
  await expect.element(view.getByText('Features')).not.toBeInTheDocument()
  await expect.element(view.getByRole('checkbox', { name: /Dell/ })).not.toBeInTheDocument()
  await view.getByRole('button', { name: 'Apply' }).click()
  expect(apply).toHaveBeenCalledExactlyOnceWith(null)
})
