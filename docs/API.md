# API Documentation

## Bot Commands

### User Bot

- `/start` - Initialize bot and show welcome message
- `/help` - Display help information
- Text message - Perform document search

### Admin Bot

- `/start` - Access admin panel
- `/menu` - Show main menu
- `/queue` - View request queue statistics

## Main Functions

### Search Functions

#### `hybridSearch(query, options)`
Performs hybrid search combining vector and keyword search.

**Parameters:**
- `query` (string): Search query
- `options` (object):
  - `vectorWeight` (number): Weight for vector search (default: 0.7)
  - `keywordWeight` (number): Weight for keyword search (default: 0.3)
  - `maxResults` (number): Maximum results to return (default: 3)
  - `minScore` (number): Minimum relevance score (default: 0.1)

**Returns:** Array of SearchResult objects

#### `searchInstructionsWithAccess(query, username)`
Search with access control.

**Parameters:**
- `query` (string): Search query
- `username` (string): User's Telegram username

**Returns:** Array of accessible search results

### Document Management

#### `grantDocumentAccess(documentId, username)`
Grant user access to a document.

**Parameters:**
- `documentId` (number): Document ID
- `username` (string): User's Telegram username

**Returns:** Success/failure object

#### `revokeDocumentAccess(documentId, username)`
Revoke user access to a document.

**Parameters:**
- `documentId` (number): Document ID
- `username` (string): User's Telegram username

**Returns:** Success/failure object

### Analytics

#### `logSearch(userId, username, query, searchType, resultsCount, responseTime, success)`
Log search query for analytics.

**Parameters:**
- `userId` (number): Telegram user ID
- `username` (string): Telegram username
- `query` (string): Search query
- `searchType` (string): Type of search performed
- `resultsCount` (number): Number of results found
- `responseTime` (number): Response time in ms
- `success` (boolean): Whether search was successful

**Returns:** void

## Environment Variables

Required environment variables:

```
BOT_TOKEN=<telegram_bot_token>
ADMIN_BOT_TOKEN=<admin_bot_token>
PGUSER=<postgres_user>
PGHOST=<postgres_host>
PGDATABASE=<postgres_database>
PGPASSWORD=<postgres_password>
PGPORT=<postgres_port>
HF_API_KEY=<huggingface_api_key>
```
