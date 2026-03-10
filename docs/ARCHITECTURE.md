# Architecture Overview

## System Components

### 1. Main Bot (`src/bot/`)
- User-facing Telegram bot
- Handles search queries
- Manages user sessions
- Provides document access

### 2. Admin Bot (`src/admin-bot/`)
- Administrative interface
- Document management
- User access control
- System monitoring

### 3. Dashboard (`src/dashboard/`)
- Web-based analytics
- Search statistics
- System health monitoring

### 4. Data Processing (`src/data/`)
- Document parsing
- Text chunking
- Metadata extraction

### 5. Utilities (`src/utils/`)
- Database operations
- Search algorithms
- Access control
- Analytics tracking

## Data Flow

```
User Query → Bot → Hybrid Search → Database
                ↓
            Ollama LLM → Response
                ↓
            User Interface
```

## Search Pipeline

1. Query received from user
2. Generate embedding using HuggingFace model
3. Perform hybrid search (vector + keyword)
4. Filter results by access permissions
5. Generate AI response using Ollama
6. Return formatted results with sources

## Database Schema

### Tables
- `instruction_chunks`: Document chunks with embeddings
- `documents`: Document metadata
- `categories`: Document categories
- `document_access`: Access control
- `admins`: Administrator list
- `search_analytics`: Search history and statistics

## Security

- Token-based authentication
- Role-based access control
- Document-level permissions
- Secure credential storage
