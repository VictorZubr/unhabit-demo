# Unhabit Demo

Unhabit помогает отказаться от вредных привычек. Можно добавить до трёх привычек и для каждой заранее записать, что делать в момент тяги. На экране «Сегодня» под названием привычки сразу видно начало плана. Полный текст открывается одним нажатием.

У каждой привычки своя история. Одна отметка об эпизоде не обнуляет прогресс.

## Состояние проекта

[Вход по почте принят 16 декабря, создание и просмотр планов — 17 декабря, отметка и отмена эпизода — 18 декабря 2026 года](docs/status.md). В OpenSpec действуют [правила доступа](openspec/specs/access/spec.md), [планов](openspec/specs/habits/spec.md), [эпизодов](openspec/specs/episodes/spec.md) и [панели «Демо»](openspec/specs/demo-panel/spec.md). Принято 44 сценария из 106. Следующая фича — [прогресс и смена даты](openspec/changes/progress-local-date/proposal.md).

[Запуск эталона](docs/acceptance/run.md) · [Инструкция запуска и сброса прототипа](prototype/README.md) · [Открыть локальный прототип](http://127.0.0.1:8096/) · [Текущее состояние](docs/status.md).

## Локальный вход по почте

Нужны mise и работающий Docker с Compose. Проверьте `mise.toml`, затем выполните в PowerShell из корня новой копии. Две команды `createdb` выполняются один раз на пустом томе PostgreSQL.

~~~powershell
mise trust ./mise.toml
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- uv sync --locked --directory apps/api
mise exec -- pnpm exec playwright install chromium
docker compose up -d --wait postgres mailpit mailpit-e2e
docker compose exec -T postgres createdb -U unhabit unhabit_api
docker compose exec -T postgres createdb -U unhabit unhabit_e2e
mise run dev
~~~

Откройте [вход](http://127.0.0.1:5173/), укажите тестовый адрес на example.com и введите шесть цифр из [Mailpit](http://127.0.0.1:18025/). После входа обновите «Сегодня». Для нового входа используйте отдельный профиль браузера. Почта остаётся на компьютере.

`dev` запускает миграции и сборку, затем отдаёт интерфейс и API с одного адреса. После правок перезапустите команду. Остановить приложение можно через Ctrl+C, сервисы — через `docker compose stop`. Параметры окружения приведены в [.env.example](.env.example). Задавайте их в оболочке. Без `APP_SECRET` локальный запуск создаёт случайный секрет на процесс. Для сохранения действующих кодов между запусками задайте постоянное случайное значение длиной от 32 символов. Для отключения панели задайте `$env:DEMO_ENABLED = 'false'`. При `APP_MODE=prod` панель исключена независимо от флага.

### Проверки пилота

После изменения API выполните `mise run contracts`. Схема dev и типы клиента хранятся в `packages/contracts`. Команда `mise run check` также сверяет их с FastAPI, проверяет типы, формат, сложность, графы импортов и правило часов. Отдельные команды — `mise run migrate`, `mise run arch`, `mise run test` и `mise run build`.

`mise run verify` выполняет проверки проекта, серверные тесты на `unhabit_api`, сборку и сценарии [входа по почте](openspec/changes/archive/2026-12-16-email-sign-in/tasks.md#фильтры-приёмки), [создания и просмотра планов](openspec/changes/archive/2026-12-17-create-view-plans/tasks.md#фильтры-приёмки) и [отметки и отмены](openspec/changes/archive/2026-12-18-record-cancel-episodes/tasks.md#фильтры-приёмки). Для повтора на готовой сборке используйте `mise run acceptance`. Для одного сценария выполните `mise run acceptance product PLAN-01`. Команда сверяет точные пары ID и названия в списке и свежем отчёте в `playwright-report/`.

Стенд запускает FastAPI на портах 18120–18122. **Таблицы приёмки в `unhabit_e2e` и отдельный Mailpit на 18026 очищаются до и после каждого сценария.** Выделяйте отдельную базу и ящик для каждого параллельного прогона. Стенд создаёт временный каталог команд для каждого набора, управляет временем и доставкой почты, наблюдает HTTP и читает PostgreSQL напрямую.

Для независимого прогона установите зависимости эталона в чистой копии по [инструкции](docs/agent-workflow.md#как-запустить-эталонные-тесты), задайте `$env:REFERENCE_DIR` равным её абсолютному пути и выполните `mise run acceptance` в копии сборки. Для отдельного стенда задайте `E2E_DATABASE_URL`, `E2E_SMTP_PORT`, `E2E_MAILPIT_URL` и `E2E_PORT`. Стенд использует три последовательных HTTP-порта начиная с `E2E_PORT` и собственные базу PostgreSQL и ящик Mailpit. Отчёты состава сборки и зарегистрированных маршрутов сохраняются в `playwright-report/deployments/`. [Результаты пилота](docs/review-email-sign-in.md).

## Документация

- [Концепция демо](docs/concept.md)
- [От прототипа до запуска — подробный план для владельца и агента](docs/roadmap.md)
- [Технологический стек и тестирование](docs/tech-stack.md)
- [Архитектура и контроль зависимостей](docs/architecture.md)
- [Работа с разными агентами](docs/agent-workflow.md)
- [Инструменты агента и выбор MCP-серверов](docs/agent-tools.md)
- [Сравнение подходов к разработке с агентами](docs/agent-methods.md)
- [Инструкции для агента](AGENTS.md)

## Проверка спецификации

Из корня при установленном mise проверь содержимое `mise.toml`, затем выполни команды. При уже доверенном файле повторять `mise trust` не требуется.

~~~powershell
mise trust ./mise.toml
mise install
mise exec -- pnpm install --frozen-lockfile
mise run check
git diff --check
~~~

`mise run check` выполняет строгую валидацию активных изменений и принятых требований OpenSpec. Сверка с реестром проверяет уникальность ID, исходные заголовки и шаги сценариев, а также покрытие решений Р-01–Р-45. Сверка пропускает архив. Команда также проверяет Markdown с локальными ссылками и якорями и синтаксис `prototype/app.js`. Доступность внешних URL проверяется отдельно.

В команду входят строгая проверка типов, Oxlint с SonarJS, форматирование oxfmt, граф импортов эталона (`mise run arch`), тесты программы сверки и сопоставление трёх списков Playwright с реестром. Для перечисления тестов запускать приложение и устанавливать браузер не требуется. [Порядок запуска браузерных проверок и сверки JSON](docs/acceptance/run.md).
