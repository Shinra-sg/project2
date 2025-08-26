# 🚀 Быстрый деплой на Render

## 1. Подготовка (5 минут)

```bash
# Проверка готовности
node check-deploy-readiness.js

# Сборка проекта
npm run build
```

## 2. Настройка Render (10 минут)

1. **Регистрация**: [render.com](https://render.com) → Sign Up
2. **Подключение GitHub**: New → Web Service → Connect Repository
3. **Выбор репозитория**: `rag-telegram-bot`
4. **Настройка сервиса**:
   - Name: `rag-telegram-bot`
   - Environment: `Node`
   - Build Command: `npm ci && npm run build`
   - Start Command: `node dist/index.js`

## 3. Переменные окружения

```
TELEGRAM_BOT_TOKEN=your_bot_token
PGUSER=rag_bot_user
PGHOST=your_db_host.render.com
PGDATABASE=rag_bot_db
PGPASSWORD=your_db_password
PGPORT=5432
NODE_ENV=production
ENABLE_DASHBOARD=false
```

## 4. База данных

1. **Создать**: New → PostgreSQL
2. **Настроить**: Database Name, User, Password
3. **Скопировать**: Connection String в переменные

## 5. Автоматический деплой

```bash
# Простой способ
./deploy-to-render.sh

# Или вручную
git add .
git commit -m "Deploy to Render"
git push origin main
```

## ✅ Проверка

- Health Check: `https://your-app.render.com/health`
- Логи: Render Dashboard → Logs
- Статус: Build History

## 🆘 Проблемы

- **Ошибка сборки**: Проверьте `npm run build` локально
- **Ошибка БД**: Проверьте переменные окружения
- **Бот не отвечает**: Проверьте `TELEGRAM_BOT_TOKEN`

## 📚 Документация

- [DEPLOY_README.md](./DEPLOY_README.md) - Подробная инструкция
- [Render Docs](https://render.com/docs) - Официальная документация
