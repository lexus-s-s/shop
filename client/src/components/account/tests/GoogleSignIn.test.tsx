import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { GoogleSignIn } from '../GoogleSignIn'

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

test('retries SDK loading, then forwards credentials only when Google returns them', async () => {
  let receiveCredential: ((response: {credential: string}) => void) | undefined
  const initialize = vi.fn((options: {client_id: string; callback: (response: {credential: string}) => void}) => {
    receiveCredential = options.callback
  })
  const renderButton = vi.fn((element: HTMLElement) => {
    const button = document.createElement('button')
    button.textContent = 'Google sign-in'
    element.replaceChildren(button)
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
