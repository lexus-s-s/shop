import { beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { CustomerAccount } from '../CustomerAccount'
import { page } from 'vitest/browser'
import { api, type User } from '../../../customerApi'
vi.mock('../../../customerApi', { spy: true })
const google = vi.hoisted(() => ({showButton: false}))
vi.mock('../GoogleSignIn', () => ({
  GoogleSignIn: ({onCredential}: {onCredential: (credential: string) => void}) =>
    google.showButton ? <button type="button" onClick={() => onCredential('demo-google-token')}>Google sign-in</button> : null,
}))

beforeEach(() => {
  vi.mocked(api).mockReset()
})

test('shows sign-in and submits email and password', async () => {
  const buyer = {id:7, name:'Demo Buyer', email:'buyer@example.test'}
  vi.mocked(api).mockResolvedValueOnce(null).mockResolvedValueOnce(buyer)
  const onUser = vi.fn()
  const view = await render(<CustomerAccount user={null} open setOpen={vi.fn()} onUser={onUser}/>)
  const dialog = view.getByRole('dialog')
  await expect.element(dialog).toMatchScreenshot('sign-in')
  await dialog.getByLabelText('Email').fill(buyer.email)
  await dialog.getByLabelText('Password').fill('demo-password')
  await dialog.getByRole('button',{name:'Sign in',exact:true}).click()
  await vi.waitFor(() => expect(onUser).toHaveBeenCalledWith(buyer))
  expect(api).toHaveBeenCalledWith('login',{email:buyer.email,password:'demo-password'})
})

test('signs out the current buyer', async () => {
  const user = {id:7, name:'Demo Buyer', email:'buyer@example.test'}
  const onUser = vi.fn()
  vi.mocked(api).mockResolvedValueOnce(user).mockResolvedValueOnce({})
  const view = await render(<CustomerAccount user={user} open={false} setOpen={vi.fn()} onUser={onUser}/>)
  await view.getByRole('button',{name:'Profile for Demo Buyer'}).click()
  await expect.element(view.getByText(user.email)).toBeVisible()
  await view.getByRole('button',{name:'Sign out'}).click()
  await vi.waitFor(() => expect(onUser).toHaveBeenLastCalledWith(null))
})

test('a rejected Google credential leaves the login dialog open and allows successful retry', async () => {
  google.showButton = true
  try {
    const buyer = {id:7, name:'Demo Buyer', email:'buyer@example.test'}
    vi.mocked(api).mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('Google sign-in could not be verified. Please try again.'))
      .mockResolvedValueOnce(buyer)
    const onUser = vi.fn()
    const setOpen = vi.fn()
    const view = await render(<CustomerAccount user={null} open setOpen={setOpen} onUser={onUser}/>)
    const dialog = view.getByRole('dialog')
    const signIn = dialog.getByRole('button', {name:'Google sign-in'})

    await signIn.click()
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('Google sign-in could not be verified. Please try again.')
    await expect.element(dialog).toBeVisible()
    expect(onUser).not.toHaveBeenCalledWith(buyer)

    await signIn.click()
    await vi.waitFor(() => expect(onUser).toHaveBeenCalledWith(buyer))
    expect(api).toHaveBeenCalledWith('google', {credential:'demo-google-token'})
    expect(setOpen).toHaveBeenCalledWith(false)
  } finally {
    google.showButton = false
  }
})

test('after a failed login the buyer can choose registration and reuse the form', async () => {
  const buyer = {id:7, name:'Demo Buyer', email:'buyer@example.test'}
  vi.mocked(api).mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error('Invalid credentials'))
    .mockResolvedValueOnce(buyer)
  const onUser = vi.fn()
  const view = await render(<CustomerAccount user={null} open setOpen={vi.fn()} onUser={onUser}/>)
  const dialog = view.getByRole('dialog')
  const email = dialog.getByLabelText('Email')
  const password = dialog.getByLabelText('Password')
  await email.fill(buyer.email)
  await password.fill('demo-password')
  await dialog.getByRole('button',{name:'Sign in',exact:true}).click()
  await expect.element(dialog.getByRole('alert')).toHaveTextContent('Invalid credentials')
  await expect.element(dialog.getByRole('heading')).toHaveTextContent('Sign in')
  await dialog.getByRole('button',{name:'Create an account',exact:true}).click()
  await expect.element(dialog.getByRole('heading')).toHaveTextContent('Create an account')
  await expect.element(password).toHaveAttribute('autocomplete','new-password')
  await expect.element(email).toHaveValue(buyer.email)
  await expect.element(password).toHaveValue('demo-password')
  await dialog.getByRole('button',{name:'Create account',exact:true}).click()
  await vi.waitFor(() => expect(onUser).toHaveBeenCalledWith(buyer))
  expect(api).toHaveBeenCalledWith('register',{email:buyer.email,password:'demo-password'})
})

test('switching between login and registration clears the previous error', async () => {
  vi.mocked(api).mockResolvedValueOnce(null).mockRejectedValueOnce('Unexpected failure')
  const view = await render(<CustomerAccount user={null} open setOpen={vi.fn()} onUser={vi.fn()}/>)
  const dialog = view.getByRole('dialog')
  await dialog.getByLabelText('Email').fill('buyer@example.test')
  await dialog.getByLabelText('Password').fill('demo-password')
  await dialog.getByRole('button',{name:'Sign in',exact:true}).click()
  await expect.element(dialog.getByRole('alert')).toHaveTextContent('Sign-in failed.')
  await dialog.getByRole('button',{name:'Create an account'}).click()
  await expect.element(dialog.getByRole('alert')).not.toBeInTheDocument()
  await expect.element(dialog.getByRole('heading')).toHaveTextContent('Create an account')
  await dialog.getByRole('button',{name:'Already have an account? Sign in'}).click()
  await expect.element(dialog.getByRole('heading')).toHaveTextContent('Sign in')
  await expect.element(dialog.getByLabelText('Password')).toHaveAttribute('autocomplete','current-password')
})

test('prevents closing the dialog while login is pending and allows closing after failure', async () => {
  let rejectLogin!: (reason: Error) => void
  vi.mocked(api).mockResolvedValueOnce(null).mockImplementationOnce(() => new Promise<User>((_, reject) => {
    rejectLogin = reject
  }))
  const setOpen = vi.fn()
  const view = await render(<CustomerAccount user={null} open setOpen={setOpen} onUser={vi.fn()}/>)
  const dialog = view.getByRole('dialog')
  await dialog.getByLabelText('Email').fill('buyer@example.test')
  await dialog.getByLabelText('Password').fill('demo-password')
  await dialog.getByRole('button',{name:'Sign in',exact:true}).click()
  await expect.element(dialog.getByRole('button',{name:'Close'})).toBeDisabled()
  const nativeDialog = document.querySelector<HTMLDialogElement>('.authDialog')!
  const cancel = new Event('cancel', {cancelable:true})
  nativeDialog.dispatchEvent(cancel)
  expect(cancel.defaultPrevented).toBe(true)
  nativeDialog.click()
  expect(nativeDialog.open).toBe(true)
  expect(setOpen).not.toHaveBeenCalled()
  rejectLogin(new Error('Invalid credentials'))
  await expect.element(dialog.getByRole('alert')).toHaveTextContent('Invalid credentials')
  await dialog.getByRole('button',{name:'Close'}).click()
  await vi.waitFor(() => expect(setOpen).toHaveBeenCalledWith(false))
})

test('a click on the dialog backdrop dismisses the idle form', async () => {
  vi.mocked(api).mockResolvedValueOnce(null)
  const setOpen = vi.fn()
  await render(<CustomerAccount user={null} open setOpen={setOpen} onUser={vi.fn()}/>)
  await expect.element(page.getByRole('dialog')).toBeVisible()
  document.querySelector<HTMLDialogElement>('.authDialog')!.click()
  await vi.waitFor(() => expect(setOpen).toHaveBeenCalledWith(false))
})

test('a failed session check shows the error and still allows opening sign-in', async () => {
  vi.mocked(api).mockRejectedValueOnce(new TypeError('Offline'))
  const setOpen = vi.fn()
  const onUser = vi.fn()
  const view = await render(<CustomerAccount user={null} open={false} setOpen={setOpen} onUser={onUser}/>)
  await expect.element(view.getByRole('alert')).toHaveTextContent('Could not check your sign-in status.')
  await view.getByRole('button',{name:'Sign in to your account'}).click()
  expect(setOpen).toHaveBeenCalledWith(true)
  expect(onUser).not.toHaveBeenCalled()
})

test('a failed logout retains the buyer and allows retry', async () => {
  const user = {id:7, name:'', email:'buyer@example.test'}
  vi.mocked(api).mockResolvedValueOnce(user)
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({})
  const onUser = vi.fn()
  const view = await render(<CustomerAccount user={user} open={false} setOpen={vi.fn()} onUser={onUser}/>)
  const avatar = view.getByRole('button',{name:/Profile for/})
  await expect.element(avatar).toHaveTextContent('B')
  await avatar.click()
  const signOut = view.getByRole('button',{name:'Sign out'})
  await signOut.click()
  await expect.element(view.getByRole('alert')).toHaveTextContent('Could not sign out. Please try again.')
  expect(onUser).not.toHaveBeenCalledWith(null)
  await signOut.click()
  await vi.waitFor(() => expect(onUser).toHaveBeenLastCalledWith(null))
  await expect.element(view.getByRole('alert')).not.toBeInTheDocument()
})

test('restoring the current session reports the buyer without a login attempt', async () => {
  const buyer = { id: 5, name: 'Test User', email: 'session@example.test' }
  vi.mocked(api).mockResolvedValueOnce(buyer)
  const onUser = vi.fn()
  await render(<CustomerAccount user={null} open={false} setOpen={vi.fn()} onUser={onUser}/>)
  await vi.waitFor(() => expect(onUser).toHaveBeenCalledExactlyOnceWith(buyer))
  expect(api).toHaveBeenCalledExactlyOnceWith('me')
})

test('ignores a session response delivered after unmount', async () => {
  let finish!: (user: User | null) => void
  vi.mocked(api).mockReturnValueOnce(new Promise<User | null>(resolve => { finish = resolve }))
  const onUser = vi.fn()
  const view = await render(<CustomerAccount user={null} open={false} setOpen={vi.fn()} onUser={onUser}/>)
  await vi.waitFor(() => expect(api).toHaveBeenCalledWith('me'))
  await view.unmount()
  finish(null)
  await Promise.resolve()
  expect(onUser).not.toHaveBeenCalled()
})

test('invalid email and short password do not submit credentials', async () => {
  vi.mocked(api).mockResolvedValueOnce(null)
  const view = await render(<CustomerAccount user={null} open setOpen={vi.fn()} onUser={vi.fn()}/>)
  const dialog = view.getByRole('dialog')
  await dialog.getByLabelText('Email').fill('invalid')
  await dialog.getByLabelText('Password').fill('short')
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  expect(api).toHaveBeenCalledExactlyOnceWith('me')
  await expect.element(dialog).toBeVisible()
})
