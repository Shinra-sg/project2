# GitHub Setup Instructions

## Шаги для загрузки проекта на GitHub

### 1. Создайте новый репозиторий на GitHub
- Перейдите на https://github.com/new
- Введите название репозитория (например: `rag-telegram-bot`)
- Выберите видимость (Public или Private)
- НЕ инициализируйте репозиторий с README, .gitignore или LICENSE (они уже есть в проекте)
- Нажмите "Create repository"

### 2. Подключите локальный репозиторий к GitHub

```bash
git remote add origin https://github.com/ваш-username/rag-telegram-bot.git
git branch -M main
git push -u origin main
```

### 3. Настройте GitHub Secrets (для CI/CD)

Перейдите в Settings → Secrets and variables → Actions и добавьте:
- `BOT_TOKEN` - токен основного бота
- `ADMIN_BOT_TOKEN` - токен админ-бота
- `HF_API_KEY` - ключ HuggingFace API

### 4. Включите GitHub Actions

GitHub Actions автоматически запустится после первого push.
Проверьте статус в разделе "Actions" вашего репозитория.

### 5. Настройте GitHub Pages (опционально)

Для публикации документации:
- Settings → Pages
- Source: Deploy from a branch
- Branch: main, folder: /docs

### 6. Добавьте темы (Topics)

В главной странице репозитория нажмите на шестеренку рядом с "About" и добавьте темы:
- telegram-bot
- rag
- ai
- nlp
- ollama
- pgvector
- typescript
- nodejs

### 7. Создайте Release

После стабилизации проекта:
```bash
git tag -a v1.0.0 -m "First stable release"
git push origin v1.0.0
```

Затем на GitHub:
- Releases → Create a new release
- Choose tag: v1.0.0
- Release title: v1.0.0 - Initial Release
- Describe this release: добавьте описание изменений

## Что уже подготовлено

✅ README.md с описанием проекта
✅ LICENSE (MIT)
✅ .gitignore с правильными исключениями
✅ .env.example для примера конфигурации
✅ CONTRIBUTING.md с правилами контрибуции
✅ DEPLOYMENT.md с инструкциями по деплою
✅ GitHub Actions workflow для CI
✅ Документация в папке docs/
✅ Очищенный код без комментариев
✅ Удалены конфиденциальные данные

## Безопасность

⚠️ Убедитесь, что:
- Файл `.env` НЕ загружен в репозиторий
- Все токены и пароли удалены из кода
- Используется `.env.example` вместо реального `.env`
- Конфиденциальные документы удалены из `src/data/raw/`

## Следующие шаги

1. Обновите README.md, заменив placeholder-ы на реальные данные
2. Добавьте скриншоты бота в папку `docs/images/`
3. Создайте Wiki для дополнительной документации
4. Настройте Issues templates для багов и feature requests
5. Добавьте CHANGELOG.md для отслеживания изменений
