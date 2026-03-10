#!/bin/bash

echo "🚀 Подготовка к деплою RAG Telegram Bot на Render..."

# Проверяем, что мы в правильной директории
if [ ! -f "package.json" ]; then
    echo "❌ Ошибка: package.json не найден. Запустите скрипт из корневой директории проекта."
    exit 1
fi

# Проверяем готовность к деплою
echo "🔍 Проверка готовности проекта..."
node check-deploy-readiness.js

if [ $? -ne 0 ]; then
    echo "❌ Проект не готов к деплою. Исправьте ошибки и попробуйте снова."
    exit 1
fi

# Собираем проект
echo "🔨 Сборка проекта..."
npm run build

if [ $? -ne 0 ]; then
    echo "❌ Ошибка сборки проекта."
    exit 1
fi

# Проверяем, что dist папка создалась
if [ ! -d "dist" ]; then
    echo "❌ Папка dist не создалась после сборки."
    exit 1
fi

echo "✅ Сборка завершена успешно!"

# Git операции
echo "📝 Подготовка Git репозитория..."

# Проверяем статус Git
if [ -z "$(git status --porcelain)" ]; then
    echo "✅ Рабочая директория чистая"
else
    echo "⚠️  Обнаружены несохраненные изменения:"
    git status --short
    
    read -p "Хотите добавить и закоммитить изменения? (y/n): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        git add .
        read -p "Введите сообщение коммита: " commit_message
        git commit -m "$commit_message"
        echo "✅ Изменения закоммичены"
    else
        echo "❌ Деплой отменен. Сохраните изменения и попробуйте снова."
        exit 1
    fi
fi

# Проверяем, есть ли удаленный репозиторий
if ! git remote get-url origin > /dev/null 2>&1; then
    echo "❌ Удаленный репозиторий не настроен."
    echo "Настройте origin: git remote add origin <your-repo-url>"
    exit 1
fi

# Push в main ветку
echo "🚀 Отправка изменений в репозиторий..."
git push origin main

if [ $? -eq 0 ]; then
    echo ""
    echo "🎉 Деплой запущен!"
    echo ""
    echo "📋 Следующие шаги:"
    echo "1. Перейдите в Render Dashboard"
    echo "2. Дождитесь завершения сборки"
    echo "3. Проверьте логи на наличие ошибок"
    echo "4. Проверьте health check: https://your-app.render.com/health"
    echo ""
    echo "🔗 Полезные ссылки:"
    echo "- Render Dashboard: https://dashboard.render.com"
    echo "- Документация: https://render.com/docs"
    echo ""
else
    echo "❌ Ошибка при отправке в репозиторий."
    exit 1
fi
