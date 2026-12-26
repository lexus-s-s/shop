import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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
  const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce' })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.goto(shop.origin)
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
  const page = await browser.newPage({ locale: 'uk-UA' })
  t.after(() => page.close())

  const missing = shop.origin + '/catalog/missing.html?source=manual'
  assert.equal((await page.goto(missing)).status(), 404)
  assert.equal(page.url(), missing)
  await page.getByRole('heading', { name: 'Сторінку не знайдено' }).waitFor()
  await page.getByRole('link', { name: 'На головну' }).click()
  assert.equal(page.url(), shop.origin + '/')
  await button(page.locator('header'), 'EN').click()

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
  await button(page.locator('header'), 'УКР').click()
  await page.reload()
  await button(page.locator('header'), 'EN').waitFor()
  assert.equal(await page.locator('footer a[href="/contacts.html#uk"]').count(), 1)
  assert.equal(await page.locator('html').getAttribute('lang'), 'uk')
  assert.equal(await page.locator('a[href="/privacy.html#uk"]').count(), 1)
})

test('a Ukrainian mobile browser starts in Ukrainian and remembers a header override', async t => {
  const page = await browser.newPage({ locale: 'uk-UA', viewport: { width: 320, height: 690 }, isMobile: true, hasTouch: true })
  t.after(() => page.close())
  await page.goto(shop.origin)
  const header = page.locator('header')
  assert.equal(await button(header, 'УКР').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('html').getAttribute('lang'), 'uk')
  assert.ok(await header.evaluate(el => el.scrollWidth <= el.clientWidth))
  await button(header, 'EN').click()
  await page.reload()
  await button(page, 'Travel laptop').waitFor()
  assert.equal(await button(header, 'EN').getAttribute('aria-pressed'), 'true')
  await button(header, 'УКР').click()
  assert.equal(await page.locator('html').getAttribute('lang'), 'uk')
})

for (const agent of ['Android', 'iPhone']) {
  test(agent + ' uses a same-tab Google return and hides unfinished button markup', async t => {
    const page = await browser.newPage({
      locale: 'en-US', isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 },
      userAgent: agent === 'Android' ? 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile Safari/537.36' :
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1',
    })
    t.after(() => page.close())
    page.setDefaultTimeout(5000)
    await page.route('**/api/customer/config', route => route.fulfill({ json: { clientId: 'fixture' } }))
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
      contentType: 'application/javascript', body: `
        window.google = { accounts: { id: {
          initialize(options) { window.signInOptions = options },
          renderButton(element) {
            element.textContent = 'Temporary unstyled content'
            window.finishRendering = () => {
              const frame = document.createElement('iframe')
              frame.src = 'about:blank'
              frame.hidden = true
              const button = document.createElement('button')
              button.textContent = 'Google'
              button.onclick = () => location.assign('/contacts.html')
              element.replaceChildren(frame, button)
            }
          }
        } } }
      `,
    }))
    await page.goto(shop.origin)
    await button(page, 'Add to cart: Travel laptop').click()
    await button(page, 'Cart · 1').click()
    await button(page, 'Sign in to check out').click()
    await page.waitForFunction(() => !!window.finishRendering)
    assert.equal(await page.getByText('Temporary unstyled content').isVisible(), false)
    assert.deepEqual(await page.evaluate(() => window.signInOptions), {
      client_id: 'fixture', ux_mode: 'redirect', login_uri: shop.origin + '/api/customer/google/redirect',
    })
    await page.evaluate(() => window.finishRendering())
    await button(page, 'Google').click()
    await page.waitForURL('**/contacts.html')
    // Simulate a return with a session. The API tests cover credential verification.
    const session = await page.request.post(shop.origin + '/api/customer/demo', { headers: { origin: shop.origin }, data: {} })
    assert.ok(session.ok())
    await page.goto(shop.origin + '/#google=success')
    await button(page, 'Place order').waitFor()
    assert.equal(await page.locator('.sum b').innerText(), '$120.00')
    assert.equal(page.url(), shop.origin + '/')
  })
}

test('an embedded browser offers a link instead of attempting Google sign-in', async t => {
  const page = await browser.newPage({ locale: 'en-US', userAgent: 'Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36' })
  t.after(() => page.close())
  await page.route('**/api/customer/config', route => route.fulfill({ json: { clientId: 'fixture' } }))
  await page.goto(shop.origin + '/#google=failed')
  await page.getByText('Google sign-in could not be verified. Please try again.').waitFor()
  await button(page, 'Copy link').waitFor()
  assert.equal(await page.locator('script[src*="/gsi/client"]').count(), 0)
  assert.equal(page.url(), shop.origin + '/')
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
  await hostedCheckout(t, page, '120.00')
  await page.getByText('Test payment confirmed').waitFor()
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

async function hostedCheckout(t, page, amount, status = 'sandbox') {
  // Intercept the external navigation. No payment data leaves the test browser.
  const checkout = 'https://www.liqpay.ua/api/3/checkout'
  await page.route('https://www.liqpay.ua/**', route => route.fulfill({
    contentType: 'text/html', body: '<title>Hosted checkout fixture</title>',
  }))
  const posted = page.waitForRequest(checkout)
  await button(page, 'Pay ' + amount + ' USD · LiqPay Sandbox').click()
  const request = await posted
  await page.waitForURL(checkout)
  assert.equal(request.method(), 'POST')
  assert.ok(request.isNavigationRequest())
  const form = new URLSearchParams(request.postData())
  assert.deepEqual([...form.keys()].sort(), ['data', 'signature'])
  const data = form.get('data')
  const key = process.env.LIQPAY_PRIVATE_KEY
  assert.equal(form.get('signature'), createHash('sha3-256').update(key + data + key).digest('base64'))
  const fields = JSON.parse(Buffer.from(data, 'base64'))
  assert.equal(fields.public_key, 'sandbox_e2e')
  assert.equal(fields.sandbox, 1)
  assert.equal(fields.action, 'pay')
  assert.equal(fields.paytypes, 'card')
  assert.equal(fields.amount, amount)
  assert.equal(fields.currency, 'USD')
  assert.equal(fields.result_url, shop.origin + '/?payment=' + fields.order_id)
  assert.equal(fields.server_url, shop.origin + '/api/payments/liqpay/webhook')
  const where = { paymentRef: fields.order_id }
  assert.equal((await shop.prisma.order.findUniqueOrThrow({ where })).status, 'PENDING')
  const actions = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://www.liqpay.ua/api/request')
    const params = JSON.parse(Buffer.from(init.body.get('data'), 'base64'))
    actions.push(params.action)
    assert.equal(params.order_id, fields.order_id)
    assert.equal(params.action, 'status')
    return Response.json({ order_id: fields.order_id, amount, currency: 'USD', status })
  })
  await page.goto(fields.result_url)
  await page.getByRole('dialog', { name: 'Payment status' }).locator('.orderRow').waitFor()
  assert.equal(await page.locator('#cart .sum').count(), 0)
  assert.equal(page.url(), shop.origin + '/')
  assert.deepEqual(actions, ['status'])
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

  const responsePromise = page.waitForResponse('**/checkout')
  await hostedCheckout(t, page, '9.90')
  const response = await responsePromise
  assert.equal(response.status(), 200)
  assert.equal(response.request().method(), 'POST')
  const headers = await response.request().allHeaders()
  assert.equal(headers.origin, shop.origin)
  assert.equal(headers['content-type'], 'application/json')
  assert.ok(headers.cookie?.includes('volt_session='))
  await page.getByText('Test payment confirmed').waitFor()
})

test('a return without provider confirmation leaves the order pending', async t => {
  const page = await pendingOrder(t, 'processing@example.test')
  await hostedCheckout(t, page, '9.90', 'processing')
  await page.getByText('Awaiting payment').waitFor()
  assert.ok(await button(page, 'Check status').isEnabled())
})

test('a blocked checkout request never submits a form', async t => {
  const page = await pendingOrder(t, 'blocked@example.test')
  let attempts = 0
  await page.route('**/checkout', route => {
    attempts++
    return route.abort('blockedbyclient')
  })
  await page.getByRole('button', { name: /Pay 9.90/ }).click()
  await page.getByText('Could not open LiqPay. Please try again.').waitFor()
  assert.equal(attempts, 1)
  assert.equal(page.url(), shop.origin + '/')
  assert.ok(await button(page, 'Check status').isEnabled())
})

test('a declined checkout returns to the cart without a second payment button', async t => {
  const page = await pendingOrder(t, 'declined@example.test')
  await hostedCheckout(t, page, '9.90', 'failure')
  await page.getByText('Payment declined').waitFor()
  assert.equal(await page.locator('.orderRow button').count(), 0)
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
