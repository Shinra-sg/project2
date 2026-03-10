# Deployment Guide

## Prerequisites

- Server with Ubuntu 20.04+ or similar Linux distribution
- PostgreSQL 14+ with pgvector extension
- Node.js 16+
- Python 3.8+
- Ollama server

## Installation Steps

### 1. Install System Dependencies

```bash
sudo apt update
sudo apt install -y nodejs npm postgresql postgresql-contrib python3 python3-pip
```

### 2. Install PostgreSQL pgvector Extension

```bash
sudo apt install postgresql-14-pgvector
```

### 3. Setup Database

```bash
sudo -u postgres psql
CREATE DATABASE ragbot;
CREATE USER ragbot WITH PASSWORD 'your_password';
GRANT ALL PRIVILEGES ON DATABASE ragbot TO ragbot;
\c ragbot
CREATE EXTENSION vector;
\q
```

### 4. Clone and Setup Project

```bash
git clone <your-repo-url>
cd rag-telegram-bot
npm install
pip3 install -r requirements.txt
```

### 5. Configure Environment

```bash
cp .env.example .env
nano .env
```

Fill in your credentials:
- BOT_TOKEN: Get from @BotFather on Telegram
- ADMIN_BOT_TOKEN: Get from @BotFather on Telegram
- Database credentials
- HF_API_KEY: Get from HuggingFace

### 6. Initialize System

```bash
npm run init:system
```

### 7. Install and Start Ollama

```bash
curl https://ollama.ai/install.sh | sh
ollama serve &
ollama pull deepseek-r1
```

### 8. Start Services

Using PM2 (recommended):

```bash
npm install -g pm2
pm2 start src/index.ts --name "main-bot" --interpreter ts-node
pm2 start src/admin-bot/index.ts --name "admin-bot" --interpreter ts-node
pm2 start src/dashboard/dashboard.ts --name "dashboard" --interpreter ts-node
pm2 save
pm2 startup
```

Or using systemd:

Create service files in `/etc/systemd/system/`:

```ini
[Unit]
Description=RAG Telegram Bot
After=network.target postgresql.service

[Service]
Type=simple
User=your-user
WorkingDirectory=/path/to/rag-telegram-bot
ExecStart=/usr/bin/npm run start
Restart=always

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
sudo systemctl enable rag-bot
sudo systemctl start rag-bot
```

## Monitoring

Check logs:
```bash
pm2 logs
```

Check status:
```bash
pm2 status
```

## Backup

Backup database:
```bash
pg_dump -U ragbot ragbot > backup.sql
```

Restore database:
```bash
psql -U ragbot ragbot < backup.sql
```

## Troubleshooting

- Check logs in `pm2 logs` or systemd journal
- Verify PostgreSQL is running: `sudo systemctl status postgresql`
- Verify Ollama is running: `curl http://localhost:11434/api/tags`
- Check environment variables in `.env`
