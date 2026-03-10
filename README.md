# RAG Telegram Bot

AI-powered Telegram bot for searching and retrieving information from corporate documents using RAG (Retrieval-Augmented Generation) technology.

## Features

- 🔍 Hybrid search (vector + keyword)
- 🤖 AI-powered responses using local LLM (Ollama)
- 📄 Multiple document format support (PDF, Markdown, Word, Excel, PowerPoint, Images)
- 🔐 Document access control system
- 👥 Admin bot for document management
- 📊 Analytics dashboard
- 🔄 Auto-processing of uploaded documents

## Tech Stack

- **Backend**: Node.js, TypeScript
- **Database**: PostgreSQL with pgvector extension
- **AI**: Ollama (deepseek-r1), HuggingFace embeddings
- **Bot Framework**: Telegraf
- **Document Processing**: Python scripts for parsing

## Prerequisites

- Node.js 16+
- PostgreSQL 14+ with pgvector extension
- Python 3.8+
- Ollama server

## Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd rag-telegram-bot
```

2. Install dependencies:
```bash
npm install
pip3 install -r requirements.txt
```

3. Configure environment variables:
```bash
cp .env.example .env
# Edit .env with your credentials
```

4. Initialize database:
```bash
npm run init:system
```

5. Start Ollama server:
```bash
ollama serve
ollama run deepseek-r1
```

## Usage

### Start all services:
```bash
npm run start:safe
```

### Individual services:
```bash
npm run start:bot        # Main user bot
npm run start:admin      # Admin bot
npm run start:dashboard  # Analytics dashboard
```

### Document management:
```bash
npm run start:parser     # Parse documents
npm run setup:access     # Setup document access
```

## Project Structure

```
├── src/
│   ├── bot/              # Main user bot
│   ├── admin-bot/        # Admin bot
│   ├── dashboard/        # Analytics dashboard
│   ├── data/             # Document storage
│   ├── utils/            # Utility functions
│   └── types/            # TypeScript types
├── requirements.txt      # Python dependencies
└── package.json          # Node.js dependencies
```

## License

MIT
