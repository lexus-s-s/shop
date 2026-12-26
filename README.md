# Catix · демомагазин

Откройте меню профиля и нажмите **«Увійти в демоакаунт»** или **Try demo account**. Пароль и регистрация не нужны. В корзине можно оформить заказ, проверить сумму и перейти на страницу LiqPay Checkout. Используйте только [тестовые карты LiqPay Sandbox](https://www.liqpay.ua/doc/api/testing). При возврате в магазин корзина откроется автоматически и покажет статус заказа.

Каждый вход создаёт отдельный профиль покупателя на час. История сохраняется при перезагрузке. После выхода или истечения часа профиль становится недоступным. При следующих демовходах сервер удаляет такие профили и их заказы партиями до десяти. Демозаказы проверяют наличие товара без изменения остатков. Обычные заказы резервируют товар.

## Один проект на Vercel

Выберите **Root Directory** `.` (корень репозитория), **Framework Preset** Other и Node.js 24.x. Оставьте команды установки и сборки из [vercel.json](vercel.json). Vite собирает витрину в `client/dist`, а запросы `/api/*` попадают в [функцию Express](api/shop.mjs). Вариант из `client/vercel.mjs` с отдельным Render API нужен только для прежней схемы запуска из `client`.

### База данных

Используйте отдельную базу Turso с тестовыми данными. Для **новой пустой базы** примените SQL-файлы по порядку через [Turso CLI](https://docs.turso.tech/cli/db/shell). Пример для PowerShell из корня проекта, где `catix-demo` — имя вашей базы.

```powershell
Get-ChildItem server/prisma/migrations -Directory | Sort-Object Name | ForEach-Object {
    Get-Content -Raw (Join-Path $_.FullName 'migration.sql') | turso db shell catix-demo
    if ($LASTEXITCODE) { throw "Ошибка миграции $($_.Name)" }
}
```

Для заполнения пустого каталога задайте в локальном `server/.env` адрес и токен этой базы. После установки зависимостей и сборки сервера выполните `npm --prefix server run seed` один раз. **Seed удаляет существующие товары.** Сборка на Vercel не запускает миграции и seed. Для локальной разработки верните адрес SQLite.

### Переменные окружения

Задайте значения в настройках проекта Vercel до развёртывания. Локальный шаблон находится в [server/.env.example](server/.env.example). Секреты храните только на сервере.

| Переменная | Значение |
| --- | --- |
| `DATABASE_URL` | Адрес Turso вида `libsql://…`. Локальная база `file:` на Vercel заблокирована. |
| `TURSO_AUTH_TOKEN` | Токен для чтения и записи в демобазу. |
| `SHOP_ORIGIN` | Основной HTTPS-адрес витрины без пути. Для Production можно использовать `https://catix-demo.vercel.app`, если это адрес вашего проекта. |
| `DEMO_ENABLED` | `true` включает кнопку и демовход. При любом другом значении доступ отключён. |
| `LIQPAY_PUBLIC_KEY`, `LIQPAY_PRIVATE_KEY` | Оба тестовых ключа с префиксом `sandbox_`. Без них оформление заказа недоступно. |
| `LIQPAY_WEBHOOK_URL` | Необязательно. Публичный HTTPS-адрес `/api/payments/liqpay/webhook` на домене витрины. |
| `GOOGLE_CLIENT_ID` | Необязательно. Для входа через Google добавьте домен витрины в разрешённые источники OAuth. |

Сервер принимает запросы на изменение данных покупателя с одного адреса. Если `SHOP_ORIGIN` пуст, используются [системные переменные Vercel](https://vercel.com/docs/environment-variables/system-environment-variables). В Production приоритет у `VERCEL_PROJECT_PRODUCTION_URL`, в Preview используется `VERCEL_URL`. Не переносите значение `SHOP_ORIGIN` из Production в Preview.

После публикации проверьте `/api/health` (ответ `{"status":"ok"}`), `/api/categories` (каталог из базы) и демовход на выбранном домене.

## Локальная проверка

Подготовьте локальную базу по [инструкции сервера](server/README.md). В `server/.env` укажите `DEMO_ENABLED=true` и `SHOP_ORIGIN=http://localhost:5173`. Из корня выполните `npm --prefix client ci`, затем в разных терминалах запустите `npm --prefix server run dev` и `npm --prefix client run dev`. Откройте [витрину](http://localhost:5173).

```powershell
npm --prefix server run test:vercel
npm --prefix server test
npm --prefix client test
npm --prefix server run test:e2e
```

Тесты проверяют собранный обработчик локально. Для заказов они используют временную SQLite и имитируют ответы LiqPay.
