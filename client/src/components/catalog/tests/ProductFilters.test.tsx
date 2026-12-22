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
