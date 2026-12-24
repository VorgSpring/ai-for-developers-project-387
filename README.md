# Календарь звонков (продолжение)

[![hexlet-check](https://github.com/VorgSpring/ai-for-developers-project-387/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/VorgSpring/ai-for-developers-project-387/actions)

Интегрируйте работу агентов в GitHub проект

Учебный проект Хекслета: https://ru.hexlet.io/programs/ai-for-developers
Как это должно работать: https://files.hexlet.app/a/2ipc5m

Гости бронируют звонки с одним владельцем календаря, без регистрации и переписки о свободном времени.

- **Гость** на странице `/book` выбирает день и свободный слот, оставляет имя, email и, если нужно, комментарий и получает подтверждение брони. Записаться можно на 14 дней вперёд, начиная с завтрашнего.
- **Владелец** на странице `/events` входит по паролю, видит предстоящие события и может отменить любое. После отмены слот снова свободен.

Звонок длится 30 минут, все даты и время показаны по московскому времени. Писем приложение не отправляет: владелец сам связывается с гостем по email.

Рабочие часы, длительность слота, размер окна записи и часовой пояс владельца заданы в `backend/src/slots.ts`.

## Стек

- **Frontend:** React, Vite, TypeScript, Mantine, React Router, TanStack Query
- **Backend:** Node.js, Express, TypeScript, PostgreSQL, Drizzle ORM
- **Контракт API:** TypeSpec, из него создаются OpenAPI, типы и Zod-схемы (`@hey-api/openapi-ts`)
- **Тесты:** Vitest, Supertest, Testing Library, Playwright
- **Упаковка:** Docker, Docker Compose

## Установка

Требования:

- Node.js 26 (точная версия указана в `.nvmrc`)
- Docker Engine 29 и Docker Compose 5

```bash
git clone https://github.com/VorgSpring/ai-for-developers-project-387.git
cd ai-for-developers-project-387
npm ci
cp .env.example .env
```

## Использование

### Разработка

В Docker работает только PostgreSQL, frontend и backend запускаются локально.

```bash
npm run db:up
npm run db:migrate
npm run dev
```

Приложение откроется на http://localhost:5173, запросы к `/api` передаются на backend.

### Изменение контракта API

Контракт описан в `shared/typespec/main.tsp`. Чтобы изменить его:

1. Отредактируйте `shared/typespec/main.tsp`.
2. Выполните `npm run contract:generate`. Команда создаст OpenAPI в `shared/openapi/`, а из него типы и Zod-схемы в `shared/src/generated/`.
3. Закоммитьте TypeSpec вместе с созданными файлами. Вручную их не редактируйте: CI падает, если они не соответствуют TypeSpec.

### Запуск в Docker

```bash
docker compose up --build
```

Для входа на `/events` нужна переменная `OWNER_PASSWORD`, Docker Compose берёт её из `.env`. Приложение откроется на http://localhost:3000. Один контейнер отдаёт и frontend, и API, миграции применяются при его старте.

Образ запускается и отдельно, без PostgreSQL. Тогда бронирования хранятся в памяти (PGlite) и пропадают при остановке контейнера:

```bash
docker build -t call-calendar .
docker run --rm -p 3000:3000 -e OWNER_PASSWORD=owner call-calendar
```

### Команды

| Команда                                   | Назначение                                           |
| ----------------------------------------- | ---------------------------------------------------- |
| `npm run dev`                             | frontend и backend с автоперезагрузкой               |
| `npm run db:up`                           | запустить PostgreSQL                                 |
| `npm run db:down`                         | остановить контейнеры проекта, данные сохраняются    |
| `npm run db:generate -- --name=имя`       | создать миграцию по схеме `backend/src/db/schema.ts` |
| `npm run db:migrate`                      | применить миграции                                   |
| `npm run contract:generate`               | создать OpenAPI, типы и Zod-схемы из TypeSpec        |
| `npm run build`                           | собрать все части проекта                            |
| `npm run lint`                            | проверить код ESLint                                 |
| `npm run format` / `npm run format:check` | отформатировать код / проверить форматирование       |
| `npm run typecheck`                       | проверить типы                                       |
| `npm test`                                | тесты Vitest, нужен запущенный PostgreSQL            |
| `npm run test:e2e`                        | собрать образ и запустить тесты Playwright           |

Перед первым запуском `npm run test:e2e` установите браузер: `npx playwright install chromium`.

### Переменные окружения

Значения для разработки есть в `.env.example`.

| Переменная          | По умолчанию                                 | Назначение                                    |
| ------------------- | -------------------------------------------- | --------------------------------------------- |
| `PORT`              | `3000`                                       | порт backend                                  |
| `DATABASE_URL`      | нет, данные хранятся в памяти                | подключение backend к базе                    |
| `OWNER_PASSWORD`    | нет, вход закрыт                             | пароль владельца для входа на `/events`       |
| `TEST_DATABASE_URL` | `postgres://app:app@localhost:5433/app_test` | база для тестов, имя заканчивается на `_test` |
| `APP_PORT`          | `3000`                                       | порт приложения на хосте в Docker Compose     |
| `DB_PORT`           | `5433`                                       | порт PostgreSQL на хосте                      |
| `POSTGRES_USER`     | `app`                                        | пользователь PostgreSQL                       |
| `POSTGRES_PASSWORD` | `app`                                        | пароль PostgreSQL                             |
| `POSTGRES_DB`       | `app`                                        | имя основной базы                             |

Без `OWNER_PASSWORD` сервер запускается, но войти на `/events` нельзя. Для `npm run db:migrate` переменная `DATABASE_URL` обязательна. Значение из `.env.example` подходит только для локального запуска. В `.env` пишите пароль в одинарных кавычках, иначе Docker Compose исказит пароль с символом `$`. Смена пароля завершает все сессии владельца.

Пароль PostgreSQL по умолчанию подходит только для локального запуска. Docker Compose подставляет его в `DATABASE_URL`, поэтому специальные символы в пароле нужно кодировать для URL или выбрать пароль без них.

---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования: авторские программы обучения с практикой, поддержкой наставников и реальными проектами, которые остаются в резюме. Этот репозиторий — один из таких проектов.
