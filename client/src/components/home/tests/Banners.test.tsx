import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { Banners } from '../Banners'
import { category } from '../../../../tests/fixtures'

test('selects a category and falls back to all products for a missing category', async () => {
  const select = vi.fn()
  const view = await render(<Banners categories={[category]} onSelect={select}/>)
  await view.getByRole('button', {name: /Tech for/}).click()
  expect(select).toHaveBeenLastCalledWith(1)
  await view.getByRole('button', {name: 'Next slide'}).click()
  await view.getByRole('button', {name: /Comfort in/}).click()
  expect(select).toHaveBeenLastCalledWith(null)
  await view.getByRole('button', {name: 'Previous slide'}).click()
  await expect.element(view.getByRole('region')).toMatchScreenshot('electronics-banner')
})
