-- Добавление полей для отслеживания обработки документов
-- Выполните этот скрипт в вашей базе данных

-- Добавляем поле для отслеживания статуса обработки
ALTER TABLE documents 
ADD COLUMN IF NOT EXISTS processed BOOLEAN DEFAULT NULL;

-- Добавляем поле для времени обработки
ALTER TABLE documents 
ADD COLUMN IF NOT EXISTS processed_at TIMESTAMP DEFAULT NULL;

-- Добавляем поле для сообщения об ошибке
ALTER TABLE documents 
ADD COLUMN IF NOT EXISTS error_message TEXT DEFAULT NULL;

-- Создаем индекс для быстрого поиска необработанных документов
CREATE INDEX IF NOT EXISTS idx_documents_processed 
ON documents(processed) 
WHERE processed IS NULL OR processed = false;

-- Создаем индекс для поиска по времени обработки
CREATE INDEX IF NOT EXISTS idx_documents_processed_at 
ON documents(processed_at);

-- Обновляем существующие документы, помечая их как обработанные
-- (если у них есть соответствующие записи в instruction_chunks)
UPDATE documents 
SET processed = true, 
    processed_at = uploaded_at
WHERE id IN (
    SELECT DISTINCT d.id 
    FROM documents d 
    INNER JOIN instruction_chunks ic ON ic.filename = d.filename
);

-- Показываем текущий статус
SELECT 
    COUNT(*) as total_documents,
    COUNT(CASE WHEN processed = true THEN 1 END) as processed_documents,
    COUNT(CASE WHEN processed = false THEN 1 END) as failed_documents,
    COUNT(CASE WHEN processed IS NULL THEN 1 END) as unprocessed_documents
FROM documents;
