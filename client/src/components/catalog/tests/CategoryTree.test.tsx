import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { CategoryTree } from '../CategoryTree'
import { page } from 'vitest/browser'
import { indexCategories } from '../categories'
import { category, child } from '../../../../tests/fixtures'

test('opens the category menu and selects a leaf', async () => {
  const select = vi.fn()
  const view = await render(<CategoryTree index={indexCategories([category, child])} path={[]} onSelect={select}
    loading={false} failed={false} onRetry={vi.fn()}/>)
  await view.getByRole('button', {name:'Catalog'}).click()
  const dialog = page.getByRole('dialog')
  await expect.element(dialog).toMatchScreenshot('category-menu')
  await dialog.getByRole('button', {name:'Laptops'}).click()
  expect(select).toHaveBeenCalledWith(2)
  await expect.element(dialog).not.toBeInTheDocument()
})
