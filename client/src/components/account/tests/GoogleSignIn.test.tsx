import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { GoogleSignIn } from '../GoogleSignIn'

test.each(['  ', 100])('invalid client id %s leaves the external SDK unloaded', async clientId => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ clientId }))
  const view = await render(<GoogleSignIn onCredential={vi.fn()}/>)
  await expect.element(view.getByText(/has not been configured/)).toBeVisible()
  expect(document.querySelector('script[src="https://accounts.google.com/gsi/client"]')).toBeNull()
})

test('invalid configuration JSON shows a recoverable error', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response('not json'))
  const view = await render(<GoogleSignIn onCredential={vi.fn()}/>)
  await expect.element(view.getByText(/Could not load Google sign-in/)).toBeVisible()
  await expect.element(view.getByRole('button', { name: 'Try again' })).toBeEnabled()
})

test('an unconfigured shop never requests the external script', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ clientId: null }))
  const view = await render(<GoogleSignIn onCredential={vi.fn()}/>)
  await expect.element(view.getByText(/has not been configured/)).toBeVisible()
  expect(document.querySelector('script[src="https://accounts.google.com/gsi/client"]')).toBeNull()
})

test('a configuration arriving after unmount does not start Google sign-in', async () => {
  let complete!: (response: Response) => void
  vi.mocked(fetch).mockReturnValueOnce(new Promise<Response>(resolve => { complete = resolve }))
  const view = await render(<GoogleSignIn onCredential={vi.fn()}/>)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  await view.unmount()
  complete(Response.json({ clientId: 'unused-client' }))
  await new Promise(resolve => requestAnimationFrame(resolve))
  expect(document.querySelector('script[src="https://accounts.google.com/gsi/client"]')).toBeNull()
})

test('reports a failed configuration request and permits another attempt', async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Network unavailable'))
    .mockResolvedValueOnce(Response.json({}))
  const onCredential = vi.fn()
  const view = await render(<GoogleSignIn onCredential={onCredential}/>)

  await expect.element(view.getByText(/Could not load Google sign-in/)).toBeVisible()
  await view.getByRole('button', {name:'Try again'}).click()
  await expect.element(view.getByText(/Google sign-in has not been configured/)).toBeVisible()
  expect(onCredential).not.toHaveBeenCalled()
})
test('shows a useful error and retries configuration without contacting Google', async () => {
  const request = vi.mocked(fetch)
  request.mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json({clientId:null}))
  const view = await render(<GoogleSignIn onCredential={vi.fn()}/>)
  await expect.element(view.getByText(/Could not load Google sign-in/)).toBeVisible()
  await view.getByRole('button',{name:'Try again'}).click()
  const notice = view.getByText(/Google sign-in has not been configured/)
  await expect.element(notice).toBeVisible()
  await expect.element(notice).toMatchScreenshot('unconfigured')
  expect(request).toHaveBeenCalledTimes(2)
})

test('a script load without the identity API reports an error and permits a fresh load', async () => {
  vi.mocked(fetch).mockImplementation(async () => Response.json({ clientId: 'missing-sdk' }))
  const append = vi.spyOn(document.head, 'append').mockImplementation(node => {
    if (node instanceof HTMLScriptElement) queueMicrotask(() => node.dispatchEvent(new Event('load')))
  })
  try {
    const view = await render(<GoogleSignIn onCredential={vi.fn()}/>)
    await expect.element(view.getByText(/Could not load Google sign-in/)).toBeVisible()
    await view.getByRole('button', { name: 'Try again' }).click()
    await vi.waitFor(() => expect(append).toHaveBeenCalledTimes(2))
  } finally {
    append.mockRestore()
  }
})

test('retries SDK loading, then forwards credentials only when Google returns them', async () => {
  let receiveCredential: ((response: {credential: string}) => void) | undefined
  const initialize = vi.fn((options: {client_id: string; callback: (response: {credential: string}) => void}) => {
    receiveCredential = options.callback
  })
  const renderButton = vi.fn((element: HTMLElement) => {
    const button = document.createElement('button')
    button.textContent = 'Google sign-in'
    const frame = document.createElement('iframe')
    frame.src = 'about:blank'
    frame.hidden = true
    element.replaceChildren(button, frame)
  })
  vi.stubGlobal('google', {accounts:{id:{initialize, renderButton}}})
  vi.mocked(fetch).mockImplementation(async () => Response.json({clientId:'demo-client'}))
  const scripts: HTMLScriptElement[] = []
  const append = document.head.append.bind(document.head)
  const appendSpy = vi.spyOn(document.head, 'append').mockImplementation((...nodes) => {
    for (const node of nodes) {
      if (node instanceof HTMLScriptElement && node.src === 'https://accounts.google.com/gsi/client') {
        scripts.push(node)
        queueMicrotask(() => node.dispatchEvent(new Event(scripts.length === 1 ? 'error' : 'load')))
      } else {
        append(node)
      }
    }
  })

  try {
    const onCredential = vi.fn()
    const view = await render(<GoogleSignIn onCredential={onCredential}/>)
    await expect.element(view.getByText(/Could not load Google sign-in/)).toBeVisible()
    expect(initialize).not.toHaveBeenCalled()
    await view.getByRole('button', {name:'Try again'}).click()
    const googleButton = view.getByRole('button', {name:'Google sign-in'})
    await expect.element(googleButton).toBeVisible()
    await expect.element(view.getByRole('button', {name:'Try again'})).not.toBeInTheDocument()
    expect(scripts).toHaveLength(2)
    expect(initialize).toHaveBeenCalledExactlyOnceWith({
      client_id:'demo-client', callback: expect.any(Function),
    })
    expect(renderButton).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({locale:'en'}))

    // A dismissed Google popup provides no credential callback to this component.
    await googleButton.click()
    expect(onCredential).not.toHaveBeenCalled()
    await expect.element(googleButton).toBeEnabled()

    await googleButton.click()
    receiveCredential?.({credential:'   '})
    await expect.element(view.getByText(/could not be verified/)).toBeVisible()
    expect(onCredential).not.toHaveBeenCalled()
    receiveCredential?.({credential:'demo-token'})
    expect(onCredential).toHaveBeenCalledExactlyOnceWith('demo-token')

    await view.unmount()
    receiveCredential?.({credential:'late-token'})
    expect(onCredential).toHaveBeenCalledTimes(1)
  } finally {
    appendSpy.mockRestore()
    vi.unstubAllGlobals()
  }
})
