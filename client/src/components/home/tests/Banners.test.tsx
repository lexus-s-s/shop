import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { Banners } from '../Banners'
import { category } from '../../../../tests/fixtures'
import { userEvent } from 'vitest/browser'

test('keyboard arrows wrap around both ends of the carousel', async () => {
  const view = await render(<Banners categories={[category]} onSelect={vi.fn()}/>)
  await view.getByRole('button', { name: 'Electronics', exact: true }).click()
  await userEvent.keyboard('{ArrowLeft}')
  await expect.element(view.getByRole('button', { name: 'Men’s shoes' })).toHaveAttribute('aria-current', 'true')
  await userEvent.keyboard('{ArrowRight}')
  await expect.element(view.getByRole('button', { name: /Tech for/ })).toBeVisible()
})

test('the slide picker opens the matching category', async () => {
  const select = vi.fn()
  const shoes = { ...category, id: 8, slug: 'mens-shoes' }
  const view = await render(<Banners categories={[shoes]} onSelect={select}/>)
  await view.getByRole('button', { name: 'Men’s shoes' }).click()
  await view.getByRole('button', { name: /Made for/ }).click()
  expect(select).toHaveBeenCalledExactlyOnceWith(8)
})

test('reduced motion starts paused and the user can resume and pause', async () => {
  const media = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
  try {
    const view = await render(<Banners categories={[]} onSelect={vi.fn()}/>)
    await view.getByRole('button', { name: 'Play slideshow' }).click()
    await view.getByRole('button', { name: 'Pause slideshow' }).click()
    await expect.element(view.getByRole('button', { name: 'Play slideshow' })).toBeVisible()
  } finally {
    media.mockRestore()
  }
})

function swipe(region: Element, x: number, y: number) {
  const touch = (clientX: number, clientY: number) => new Touch({ identifier: 1, target: region, clientX, clientY })
  region.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(100, 100)] }))
  region.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [touch(x, y)] }))
}

test('horizontal swipes advance and reverse the carousel', async () => {
  const view = await render(<Banners categories={[]} onSelect={vi.fn()}/>)
  const region = view.getByRole('region').element()
  swipe(region, 20, 105)
  await expect.element(view.getByRole('button', { name: /Comfort in/ })).toBeVisible()
  swipe(region, 180, 105)
  await expect.element(view.getByRole('button', { name: /Tech for/ })).toBeVisible()
})

test('scrolling vertically and short touches keep the current slide', async () => {
  const view = await render(<Banners categories={[]} onSelect={vi.fn()}/>)
  const region = view.getByRole('region').element()
  swipe(region, 40, 200)
  swipe(region, 80, 100)
  await expect.element(view.getByRole('button', { name: /Tech for/ })).toBeVisible()
})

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
