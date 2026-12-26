import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { chromium } from 'playwright'
import { startStorefront } from '../../server/testing/storefront.mjs'

const shop = await startStorefront(after)
const browser = await chromium.launch({
  channel: process.env.TEST_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
})
after(() => browser.close())

function button(page, name) {
  return page.getByRole('button', { name, exact: true })
}

async function visit(t) {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.goto(shop.origin)
  await button(page, 'English').click()
  await button(page, 'Travel laptop').waitFor()
  return page
}

async function register(page, email) {
  await button(page, 'Sign in to your account').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, 'Create an account').click()
  await dialog.getByLabel('Email').fill(email)
  await dialog.getByLabel('Password').fill('fixture-password')
  await button(dialog, 'Create account').click()
  await button(page, 'Profile for ' + email.split('@')[0]).waitFor()
}

test('an unknown address returns a localized 404 with a link to the store', async t => {
  const page = await browser.newPage()
  t.after(() => page.close())

  const missing = shop.origin + '/catalog/missing.html?source=manual'
  assert.equal((await page.goto(missing)).status(), 404)
  assert.equal(page.url(), missing)
  await page.getByRole('heading', { name: 'Сторінку не знайдено' }).waitFor()
  await page.getByRole('link', { name: 'На головну' }).click()
  assert.equal(page.url(), shop.origin + '/')
  await button(page, 'English').click()

  assert.equal((await page.goto(shop.origin + '/missing')).status(), 404)
  await page.getByRole('heading', { name: 'Page not found' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Back to homepage' }).getAttribute('href'), '/')
  assert.equal((await page.goto(shop.origin + '/contacts.html')).status(), 200)
})

test('catalog menu opens a leaf, sorts by price and filters available items', async t => {
  const page = await visit(t)
  await button(page, 'Catalog').click()
  await button(page.getByRole('dialog'), 'Laptops').click()
  await page.getByRole('combobox').selectOption('desc')
  const products = page.locator('.product')
  assert.deepEqual(await products.allTextContents(), ['Travel laptop', 'Studio laptop'])
  await page.getByLabel('In stock only').check()
  await button(page, 'Apply').click()
  await button(page, 'Studio laptop').waitFor({ state: 'hidden' })
  assert.deepEqual(await products.allTextContents(), ['Travel laptop'])
})

test('a parent category includes products from its children', async t => {
  const page = await visit(t)
  await page.locator('.quick').getByRole('button', { name: /Electronics/ }).click()
  await button(page, 'Studio laptop').waitFor()
  assert.equal(await page.locator('.product').count(), 2)
  assert.match(await page.locator('.catalogPath').innerText(), /Electronics/)
})

test('the final page contains the remaining item and returns to page one', async t => {
  const page = await visit(t)
  await button(page, 'All products →').click()
  await button(page, 'Next').click()
  await button(page, 'Atlas 15').waitFor()
  assert.equal(await page.locator('.product').count(), 1)
  assert.ok(await button(page, 'Next').isDisabled())
  await button(page, 'Previous').click()
  await button(page, 'Travel laptop').waitFor()
  assert.equal(await page.locator('.product').count(), 16)
})

test('an empty search can be replaced with a matching query', async t => {
  const page = await visit(t)
  const search = page.getByRole('searchbox')
  await search.fill('not-in-catalog')
  await search.press('Enter')
  await page.getByText('No products found.').waitFor()
  await search.fill('Studio')
  await search.press('Enter')
  await button(page, 'Studio laptop').waitFor()
  assert.deepEqual(await page.locator('.product').allTextContents(), ['Studio laptop'])
})

test('a search suggestion opens an unavailable item with its current price', async t => {
  const page = await visit(t)
  await page.getByRole('searchbox').fill('Studio')
  await page.locator('#search-suggestions').getByRole('button', { name: /Studio laptop/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Out of stock').waitFor()
  assert.ok(await button(dialog, 'Add to cart').isDisabled())
  assert.equal(await dialog.locator('b').innerText(), '$89.99')
})

test('cart quantities respect the database stock and recompute totals', async t => {
  const page = await visit(t)
  await button(page, 'Add to cart: Travel laptop').click()
  await button(page, 'Cart · 1').click()
  const increase = button(page, 'Increase quantity: Travel laptop')
  await increase.click()
  assert.ok(await increase.isDisabled())
  assert.equal(await page.locator('.sum b').innerText(), '$240.00')
  await button(page, 'Decrease quantity: Travel laptop').click()
  assert.equal(await page.locator('.sum b').innerText(), '$120.00')
})

test('language preference survives reload and updates the store links', async t => {
  const page = await visit(t)
  await page.reload()
  await button(page, 'All products →').waitFor()
  await button(page, 'Українська').click()
  await page.reload()
  await button(page, 'English').waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), 'uk')
  assert.equal(await page.locator('a[href="/privacy.html#uk"]').count(), 1)
})

test('sign-up persists across reload and signing out revokes the session', async t => {
  const page = await visit(t)
  await register(page, 'session@example.test')
  await page.reload()
  await button(page, 'Profile for session').click()
  await button(page, 'Sign out').click()
  await button(page, 'Sign in to your account').waitFor()
  await page.reload()
  await button(page, 'Sign in to your account').waitFor()
  assert.equal((await page.context().cookies()).some(cookie => cookie.name === 'volt_session'), false)
})

test('demo access supports reload, sandbox checkout and sign-out without depleting stock', async t => {
  const page = await visit(t)
  await button(page, 'Sign in to your account').click()
  await button(page, 'Try demo account').click()
  await button(page, 'Profile for Demo Buyer').waitFor()
  await page.reload()
  await button(page, 'Profile for Demo Buyer').waitFor()
  await button(page, 'Add to cart: Travel laptop').click()
  await button(page, 'Cart · 1').click()
  await button(page, 'Place order').click()
  await page.getByText('Awaiting payment').waitFor()
  const actions = mockSandbox(t)
  await button(page, 'Pay 120.00 USD · LiqPay Sandbox').click()
  await page.getByText('Test payment confirmed').waitFor()
  assert.deepEqual(actions, ['status', 'paytoken'])
  const product = await shop.prisma.product.findUniqueOrThrow({ where: { id: shop.laptop.id } })
  assert.equal(product.stock, shop.laptop.stock)
  await page.keyboard.press('Escape')
  await button(page, 'Profile for Demo Buyer').click()
  await page.getByText('Demo session · 1 hour').waitFor()
  await button(page, 'Sign out').click()
  await button(page, 'Sign in to your account').waitFor()
})

test('an unknown login can be registered with the same form', async t => {
  const page = await visit(t)
  await button(page, 'Sign in to your account').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Email').fill('newbuyer@example.test')
  await dialog.getByLabel('Password').fill('fixture-password')
  await button(dialog, 'Sign in').click()
  await dialog.getByText('Check your email and password or sign in with Google.').waitFor()
  await button(dialog, 'Create an account').click()
  await button(dialog, 'Create account').click()
  await button(page, 'Profile for newbuyer').waitFor()
})

test('a wrong password keeps the login open and does not restore a profile', async t => {
  const page = await visit(t)
  const email = 'wrongpassword@example.test'
  await register(page, email)
  await button(page, 'Profile for wrongpassword').click()
  await button(page, 'Sign out').click()
  await button(page, 'Sign in to your account').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Email').fill(email)
  await dialog.getByLabel('Password').fill('incorrect-password')
  await button(dialog, 'Sign in').click()
  await dialog.getByText('Check your email and password or sign in with Google.').waitFor()
  assert.equal((await page.context().cookies()).some(cookie => cookie.name === 'volt_session'), false)
  await page.reload()
  await button(page, 'Sign in to your account').waitFor()
})

test('duplicate registration cannot replace an existing account or start a session', async t => {
  const email = 'duplicate@example.test'
  const owner = await visit(t)
  await register(owner, email)
  const page = await visit(t)
  await button(page, 'Sign in to your account').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, 'Create an account').click()
  await dialog.getByLabel('Email').fill(email.toUpperCase())
  await dialog.getByLabel('Password').fill('different-password')
  await button(dialog, 'Create account').click()
  await dialog.getByText('This email is already registered.').waitFor()
  assert.equal((await page.context().cookies()).some(cookie => cookie.name === 'volt_session'), false)
  await owner.reload()
  await button(owner, 'Profile for duplicate').waitFor()
})

test('expiration during checkout requires fresh login and keeps the cart', async t => {
  const page = await visit(t)
  const email = 'expired@example.test'
  await register(page, email)
  await button(page, 'Add to cart: Travel laptop').click()
  await button(page, 'Cart · 1').click()
  await shop.prisma.user.update({ where: { email }, data: { sessionUntil: new Date(0) } })
  await button(page, 'Place order').click()
  await page.getByText('Your session expired. Sign in again.').waitFor()
  assert.equal(await shop.prisma.order.count({ where: { user: { email } } }), 0)
  await button(page, 'Sign in to check out').click()
  const dialog = page.getByRole('dialog', { name: 'Sign in' })
  await dialog.getByLabel('Email').fill(email)
  await dialog.getByLabel('Password').fill('fixture-password')
  await button(dialog, 'Sign in').click()
  await button(page, 'Place order').waitFor()
  assert.equal(await page.locator('.sum b').innerText(), '$120.00')
})

test('an invalid session cookie restores neither the account nor its orders', async t => {
  const page = await visit(t)
  await register(page, 'revoked@example.test')
  const context = page.context()
  const cookie = (await context.cookies()).find(item => item.name === 'volt_session')
  await context.addCookies([{ ...cookie, value: '0'.repeat(64) }])
  await page.reload()
  await button(page, 'Sign in to your account').waitFor()
  assert.equal((await context.request.get(shop.origin + '/api/customer/orders')).status(), 401)
})

test('placing an order reserves stock and restores pending history after reload', async t => {
  const page = await visit(t)
  await register(page, 'orders@example.test')
  await button(page, 'Add to cart: Atlas 1').click()
  await button(page, 'Cart · 1').click()
  await button(page, 'Place order').click()
  await page.getByText('Awaiting payment').waitFor()
  const book = await shop.prisma.product.findFirstOrThrow({ where: { name: 'Atlas 1' } })
  assert.equal(book.stock, 19)
  await page.reload()
  await button(page, 'Cart · 0').click()
  await page.getByText('Awaiting payment').waitFor()
  assert.match(await page.locator('.orderRow strong').innerText(), /\$9\.90/)
})

async function pendingOrder(t, email) {
  const page = await visit(t)
  await register(page, email)
  await button(page, 'Add to cart: Atlas 1').click()
  await button(page, 'Cart · 1').click()
  await button(page, 'Place order').click()
  await page.getByText('Awaiting payment').waitFor()
  return page
}

function mockSandbox(t, beforePayment) {
  const actions = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://www.liqpay.ua/api/request')
    const fields = JSON.parse(Buffer.from(init.body.get('data'), 'base64'))
    actions.push(fields.action)
    if (fields.action === 'status') return Response.json({ status: 'error', err_code: 'payment_not_found' })
    assert.equal(fields.action, 'paytoken')
    await beforePayment?.()
    return Response.json({ order_id: fields.order_id, amount: fields.amount, currency: 'USD', status: 'sandbox' })
  })
  return actions
}

test('a preview adds once, closes, and checkout submits one authenticated payment POST', async t => {
  const page = await visit(t)
  await register(page, 'pay@example.test')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const animations = []
  await page.exposeFunction('previewAnimation', name => animations.push(name))
  await page.evaluate(() => {
    document.addEventListener('animationend', event => {
      if (event.target.matches('.productPreview')) window.previewAnimation(event.animationName)
    })
  })
  await button(page, 'Atlas 1').click()
  await button(page, 'Add to cart').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.ok(animations.includes('closePreview'))
  await button(page, 'Cart · 1').click()
  await button(page, 'Place order').click()
  await page.getByText('Awaiting payment').waitFor()

  const actions = mockSandbox(t)
  const responsePromise = page.waitForResponse('**/sandbox-pay')
  await page.getByRole('button', { name: /Pay 9.90/ }).click()
  const response = await responsePromise
  assert.equal(await response.finished(), null)
  assert.equal(response.status(), 200)
  assert.equal(response.request().method(), 'POST')
  const headers = await response.request().allHeaders()
  assert.equal(headers.origin, shop.origin)
  assert.equal(headers['content-type'], 'application/json')
  assert.ok(headers.cookie?.includes('volt_session='))
  assert.deepEqual(await response.json(), { status: 'PAID' })
  await page.getByText('Test payment confirmed').waitFor()
  assert.deepEqual(actions, ['status', 'paytoken'])
})

test('leaving during a payment preserves its result when returning to the store', async t => {
  const email = 'leaving@example.test'
  const page = await pendingOrder(t, email)
  const gate = Promise.withResolvers()
  const actions = mockSandbox(t, () => gate.promise)
  try {
    await page.getByRole('button', { name: /Pay 9.90/ }).click()
    await t.waitFor(() => actions.includes('paytoken'))
    await page.goto('about:blank')
  } finally {
    gate.resolve()
  }
  await t.waitFor(async () => {
    const order = await shop.prisma.order.findFirstOrThrow({ where: { user: { email } } })
    return order.status === 'PAID'
  })
  await page.goto(shop.origin)
  await button(page, 'Cart · 0').click()
  await page.getByText('Test payment confirmed').waitFor()
  assert.deepEqual(actions, ['status', 'paytoken'])
})

test('a blocked payment triggers a read-only check and never resubmits the charge', async t => {
  const page = await pendingOrder(t, 'blocked@example.test')
  const actions = mockSandbox(t)
  let attempts = 0
  await page.route('**/sandbox-pay', route => {
    attempts++
    return route.abort('blockedbyclient')
  })
  await page.getByRole('button', { name: /Pay 9.90/ }).click()
  await page.getByText('Payment request interrupted. Check the order status before trying again.').waitFor()
  assert.equal(attempts, 1)
  assert.deepEqual(actions, ['status'])
  assert.ok(await button(page, 'Check status').isEnabled())
})

test('losing the response after payment recovers the confirmed order without charging again', async t => {
  const page = await pendingOrder(t, 'interrupted@example.test')
  const actions = mockSandbox(t)
  let attempts = 0
  await page.route('**/sandbox-pay', async route => {
    attempts++
    const response = await route.fetch()
    assert.equal(response.status(), 200)
    await route.abort('aborted')
  })
  await page.getByRole('button', { name: /Pay 9.90/ }).click()
  await page.getByText('Test payment confirmed').waitFor()
  assert.equal(attempts, 1)
  assert.deepEqual(actions, ['status', 'paytoken'])
})

test('a stock conflict leaves the cart intact and creates no order', async t => {
  const page = await visit(t)
  await register(page, 'conflict@example.test')
  await button(page, 'Add to cart: Travel laptop').click()
  await button(page, 'Cart · 1').click()
  const where = { id: shop.laptop.id }
  t.after(() => shop.prisma.product.update({ where, data: { stock: shop.laptop.stock } }))
  await shop.prisma.product.update({ where, data: { stock: 0 } })
  await button(page, 'Place order').click()
  await page.getByText('Check product availability and order status.').waitFor()
  assert.equal(await page.locator('.sum b').innerText(), '$120.00')
  assert.equal(await shop.prisma.order.count({ where: { user: { email: 'conflict@example.test' } } }), 0)
})

test('one scheduled request updates the tile and preview from SQLite', async t => {
  const page = await visit(t)
  await button(page, 'Travel laptop').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('$120.00').waitFor()
  const where = { id: shop.laptop.id }
  t.after(() => shop.prisma.product.update({ where, data: { priceCents: shop.laptop.priceCents } }))
  const requests = []
  page.on('request', request => {
    if (request.url().startsWith(shop.origin + '/api/')) requests.push(request.url())
  })
  await shop.prisma.product.update({ where, data: { priceCents: 7500 } })
  await dialog.getByText('$75.00').waitFor({ timeout: 15000 })
  assert.deepEqual(requests, [shop.origin + '/api/products/view?detail=' + shop.laptop.id])
  assert.equal(await page.locator('.tile').filter({ hasText: 'Travel laptop' }).locator('b').innerText(), '$75.00')
})
