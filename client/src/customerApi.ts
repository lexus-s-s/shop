export type User = { id: number; name: string; email: string }
export class RegistrationRequired extends Error {}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api/customer/' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) {
    if (path === 'login' && res.status === 401) {
      const { code } = await res.json()
      if (code === 'REGISTRATION_REQUIRED') throw new RegistrationRequired()
      throw new Error('Проверьте пароль или войдите через Google.')
    }
    if (path === 'google') {
      if (res.status === 409) throw new Error('Этот email уже зарегистрирован. Войдите с паролем.')
      throw new Error('Не удалось подтвердить вход через Google. Попробуйте ещё раз.')
    }
    const messages: Record<number, string> = {
      400: 'Проверьте введённые данные.', 401: 'Проверьте email и пароль или войдите снова.',
      403: 'Адрес магазина не совпадает с SHOP_ORIGIN. Откройте магазин по настроенному адресу.',
      502: 'LiqPay не подтвердил результат. Проверьте статус этого заказа перед повторной оплатой.',
      409: path === 'register' ? 'Этот email уже зарегистрирован.' : 'Проверьте доступность товаров и статус заказа.',
      503: 'Добавьте тестовые ключи LiqPay в server/.env и перезапустите backend.',
    }
    throw new Error(messages[res.status] ?? 'Сервис временно недоступен. Попробуйте ещё раз.')
  }
  return res.json()
}
