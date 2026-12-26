import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { CategoryTree } from '../CategoryTree'
import { page } from 'vitest/browser'
import { indexCategories } from '../categories'
import { category, child } from '../../../../tests/fixtures'

async function openMenu(categories = [category, child], loading = false, failed = false) {
  const onSelect = vi.fn()
  const onRetry = vi.fn()
  const view = await render(<CategoryTree index={indexCategories(categories)} path={[]} onSelect={onSelect}
    loading={loading} failed={failed} onRetry={onRetry}/>)
  await view.getByRole('button', { name: 'Catalog' }).click()
  return { dialog: page.getByRole('dialog'), onSelect, onRetry }
}

test('shows a loading status while the tree is unavailable', async () => {
  const { dialog } = await openMenu([], true)
  await expect.element(dialog.getByRole('status', { name: 'Loading categories' })).toBeVisible()
})

test('retries a failed category request without selecting a category', async () => {
  const { dialog, onSelect, onRetry } = await openMenu([], false, true)
  await dialog.getByRole('button', { name: 'Try again' }).click()
  expect(onRetry).toHaveBeenCalledOnce()
  expect(onSelect).not.toHaveBeenCalled()
})

test('the empty tree still permits browsing all products', async () => {
  const { dialog, onSelect } = await openMenu([])
  await expect.element(dialog.getByText('No categories yet.')).toBeVisible()
  await dialog.getByRole('button', { name: 'All products' }).click()
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(null)
})

test('selects a nested group with its descendants', async () => {
  const { dialog, onSelect } = await openMenu([category, child, { ...child, parentId: child.id, id: 3, slug: 'gaming' }])
  await dialog.getByText('Laptops', { exact: true }).hover()
  await dialog.getByRole('button', { name: 'Shop all Laptops' }).click()
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(child.id)
})

test('switches root panels and selects the entire second branch', async () => {
  const home = { ...category, id: 3, slug: 'home' }
  const { dialog, onSelect } = await openMenu([category, child, home, { ...child, id: 4, parentId: 3, slug: 'furniture' }])
  await dialog.getByRole('button', { name: 'Home', exact: true }).click()
  await expect.element(dialog.getByRole('button', { name: 'Furniture' })).toBeVisible()
  await dialog.getByRole('button', { name: /Shop this category/ }).click()
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(home.id)
})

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
