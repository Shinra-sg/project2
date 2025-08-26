# Деплой RAG Telegram Bot на Render

## Подготовка к деплою

### 1. Создание аккаунта на Render
- Зарегистрируйтесь на [render.com](https://render.com)
- Подключите ваш GitHub репозиторий

### 2. Настройка переменных окружения
В Render Dashboard создайте следующие переменные окружения:

```
TELEGRAM_BOT_TOKEN=your_bot_token_here
PGUSER=rag_bot_user
PGHOST=your_database_host.render.com
PGDATABASE=rag_bot_db
PGPASSWORD=your_database_password
PGPORT=5432
NODE_ENV=production
ENABLE_DASHBOARD=false
```

### 3. Создание базы данных
1. В Render Dashboard создайте новую PostgreSQL базу данных
2. Скопируйте данные подключения в переменные окружения
3. База данных будет автоматически создана согласно `render.yaml`

## Процесс деплоя

### Автоматический деплой (рекомендуется)
1. Push в ветку `main` автоматически запустит деплой
2. Render использует `render.yaml` для конфигурации
3. Docker образ будет собран автоматически

### Ручной деплой
1. В Render Dashboard создайте новый Web Service
2. Укажите репозиторий и ветку
3. Выберите "Docker" как Environment
4. Укажите Build Command: `docker build -t rag-telegram-bot .`
5. Укажите Start Command: `docker run -p $PORT:3000 rag-telegram-bot`

## Проверка деплоя

### Health Check
После деплоя проверьте endpoint: `https://your-app.render.com/health`

### Логи
В Render Dashboard просматривайте логи для диагностики проблем

### База данных
Убедитесь, что база данных доступна и таблицы созданы

## Возможные проблемы

### 1. Ошибки подключения к БД
- Проверьте переменные окружения
- Убедитесь, что база данных запущена
- Проверьте firewall настройки

### 2. Ошибки сборки Docker
- Проверьте Dockerfile
- Убедитесь, что все зависимости указаны в package.json

### 3. Проблемы с Telegram Bot
- Проверьте TELEGRAM_BOT_TOKEN
- Убедитесь, что бот не заблокирован

## Мониторинг

### Логи приложения
- В Render Dashboard → Logs
- Настройте алерты при ошибках

### Метрики
- CPU и Memory usage
- Response time
- Error rate

## Обновления

Для обновления приложения:
1. Push изменения в `main` ветку
2. Render автоматически пересоберет и перезапустит сервис
3. Проверьте логи на наличие ошибок

## Безопасность

- Никогда не коммитьте `.env` файлы
- Используйте секреты Render для чувствительных данных
- Регулярно обновляйте зависимости
- Мониторьте доступ к базе данных
