# Учебный запуск backend и контракт витрины

Проверено в PowerShell с Node.js 24.19.0 и npm 11.17.0. Выполняйте команды в каталоге `server` чистой копии проекта. Для установки и загрузки каталога DummyJSON нужен интернет. Seed заменяет товары в выбранной базе.

```powershell
$ErrorActionPreference = 'Stop'
$env:DATABASE_URL = 'file:./training.db'
New-Item training.db -ItemType File -ErrorAction Stop | Out-Null
npm.cmd ci --no-audit --no-fund
if ($LASTEXITCODE) { throw 'npm ci failed' }
.\node_modules\.bin\prisma7.cmd migrate deploy --config prisma7.config.ts
if ($LASTEXITCODE) { throw 'Migration failed' }
.\node_modules\.bin\prisma7.cmd generate --config prisma7.config.ts
if ($LASTEXITCODE) { throw 'Generation failed' }
npm.cmd run seed
if ($LASTEXITCODE) { throw 'Seed failed' }
node --import tsx src/index.ts
```

Второе окно PowerShell, пока сервер работает:

```powershell
$api = 'http://127.0.0.1:3000/api'
$categories = Invoke-RestMethod "$api/categories"
$category = $categories | Where-Object slug -eq 'beauty'
$list = Invoke-RestMethod "$api/products?categoryId=$($category.id)&pageSize=1"
$card = Invoke-RestMethod "$api/products/$($list.items[0].id)"
$card | ConvertTo-Json
```

## Примеры из проверенного запуска

`GET /api/categories` вернул массив из 36 категорий. Один элемент:

```json
{"id":13,"name":"beauty","slug":"beauty","parentId":10}
```

`parentId` связывает категорию с родительской, у корня значение равно `null`. Для запроса списка используйте ID выбранного элемента. Фильтр включает вложенные категории.

`GET /api/products?categoryId=13&pageSize=1`:

```json
{
  "items": [{
    "id": 1,
    "name": "Essence Mascara Lash Princess",
    "description": "The Essence Mascara Lash Princess is a popular mascara known for its volumizing and lengthening effects. Achieve dramatic lashes with this long-lasting and cruelty-free formula.",
    "priceCents": 999,
    "stock": 99,
    "imageUrl": "https://cdn.dummyjson.com/product-images/beauty/essence-mascara-lash-princess/thumbnail.webp",
    "categoryId": 13,
    "createdAt": "2026-12-18T18:39:16.408Z",
    "updatedAt": "2026-12-18T18:39:16.408Z"
  }],
  "total": 5,
  "page": 1,
  "pageSize": 1
}
```

`total` — число товаров с учётом фильтра до разбиения на страницы. При пустом результате `items` пуст. Для карточки используйте ID из списка. В этом запуске `GET /api/products/1` вернул HTTP 200 и ровно объект из `items[0]` выше. Цена передаётся целым числом в центах, `imageUrl` может быть `null`. Для отсутствующего товара карточка возвращает 404, для некорректного ID — 400. ID, даты и содержимое учебного каталога относятся к конкретному заполнению.
# Покупатели и тестовая оплата USD

В существующий `server/.env` добавьте `LIQPAY_PUBLIC_KEY` и `LIQPAY_PRIVATE_KEY`. Обе переменные принимают тестовые ключи с префиксом `sandbox_`. Перезапустите backend после изменения ключей. Клиент открывайте по адресу http://localhost:5173. Если используете другой адрес Vite, задайте его в `SHOP_ORIGIN`.

После обновления существующей учебной базы выполните из `server`:

```powershell
.\node_modules\.bin\prisma7.cmd migrate deploy --config prisma7.config.ts
.\node_modules\.bin\prisma7.cmd generate --config prisma7.config.ts
```

Добавьте товар в корзину, войдите и выберите «Оформить заказ». В разделе «Мои заказы» нажмите «Оплатить … USD · LiqPay Sandbox». Магазин отправит подписанную форму на [LiqPay Checkout](https://www.liqpay.ua/doc/api/internet_acquiring/checkout) в текущей вкладке. Вводите только [тестовые данные LiqPay](https://www.liqpay.ua/doc/api/testing). После возврата в магазин откроется корзина. Сервер сверит статус, номер заказа, сумму и валюту с LiqPay. Сам переход по ссылке возврата не подтверждает оплату. Если результат пока неизвестен, нажмите «Проверить статус» позже.

Ожидающий заказ резервирует товары. Подтверждённый отказ снимает резерв при проверке статуса. Для незавершённых платежей автоматического истечения резерва пока нет.

Для уведомлений LiqPay задайте в `server/.env` переменную `LIQPAY_WEBHOOK_URL` с полным публичным HTTPS-адресом обработчика, например `https://shop.example.com/api/payments/liqpay/webhook`. После перезапуска сервер передаёт адрес в `server_url` при создании платежа. Обработчик принимает POST формы с полями `data` и `signature`. При локальной работе без публичного адреса доступна проверка статуса через «Мои заказы».

При работе через Dev Tunnels публикуйте только маршрут `POST /api/payments/liqpay/webhook` через отдельный прокси без интерактивного входа. Оставьте проверку подписи LiqPay включённой. Для проверки доступности отправьте форму с заведомо неверной подписью без cookie. Обработчик магазина вернёт `400`. Ответ `401` с заголовком `WWW-Authenticate: tunnel` означает, что туннель требует авторизацию и запрос до магазина не дошёл.

## Вход покупателя через Google

В Google Cloud создайте OAuth Client ID типа Web application. Добавьте `http://localhost` и `http://localhost:5173` отдельными строками в Authorized JavaScript origins. Для тестового приложения при необходимости добавьте свой аккаунт в Test users. Запишите полученный Client ID в `GOOGLE_CLIENT_ID` исходного `server/.env` и перезапустите backend. При совпадении email с существующей парольной учётной записью используйте пароль.

На компьютере вход открывается во всплывающем окне. На телефоне Google возвращает браузер в магазин в той же вкладке. В [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients) откройте тот же OAuth-клиент и добавьте точные адреса в **Authorized redirect URIs**.

- Для локальной проверки в мобильном режиме браузера используйте `http://localhost:5173/api/customer/google/redirect`.
- Перед публикацией для основного домена добавьте `https://catix-store.vercel.app/api/customer/google/redirect`. Если домен изменится, замените его в обеих настройках клиента Google.

В **Authorized JavaScript origins** укажите только адреса сайтов без пути. При ошибке `redirect_uri_mismatch` проверьте протокол, домен, порт и весь путь. На физическом телефоне `localhost` указывает на сам телефон. Для проверки на компьютере используйте режим мобильного устройства в DevTools с эмуляцией касаний и перезагрузите страницу.

При возврате сервер сверяет защитный токен из формы и cookie, затем проверяет Google ID token. Сеанс восстанавливается через `/api/customer/me`. Корзина сохраняется на время перехода в хранилище вкладки на 15 минут, если доступ к нему разрешён. [Встроенные WebView не поддерживают вход Google](https://developers.google.com/identity/siwg/best-practices). Откройте ссылку во внешнем браузере.
