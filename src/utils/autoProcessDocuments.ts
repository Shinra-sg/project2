import pool from './db';
import { parseDocument } from './documentParsers';
import path from 'path';
import fs from 'fs';

export class AutoDocumentProcessor {
  /**
   * Автоматически обрабатывает новый загруженный документ
   */
  async processNewDocument(documentId: number): Promise<{
    success: boolean;
    message: string;
    chunksCount?: number;
  }> {
    try {
      console.log(`🔄 Автоматическая обработка нового документа ID: ${documentId}`);

      // Получаем информацию о документе
      const docResult = await pool.query(
        "SELECT filename, type, original_name FROM documents WHERE id = $1",
        [documentId]
      );

      if (docResult.rows.length === 0) {
        return {
          success: false,
          message: `Документ с ID ${documentId} не найден`
        };
      }

      const document = docResult.rows[0];
      const filePath = document.filename;

      // Проверяем существование файла
      if (!fs.existsSync(filePath)) {
        return {
          success: false,
          message: `Файл ${filePath} не найден на диске`
        };
      }

      // Парсим документ
      const parsedDoc = await parseDocument(filePath);
      
      // Разбиваем на чанки
      const chunks = this.splitIntoChunks(parsedDoc.content);
      
      // Сохраняем чанки в базу данных
      let processedChunks = 0;
      for (const chunk of chunks) {
        await this.saveChunk(chunk, documentId, path.basename(filePath), document.type);
        processedChunks++;
      }

      // Обновляем статус документа в базе
      await pool.query(
        "UPDATE documents SET processed = true, processed_at = NOW() WHERE id = $1",
        [documentId]
      );

      console.log(`✅ Документ ${document.original_name || path.basename(filePath)} успешно обработан`);
      
      return {
        success: true,
        message: `Документ "${document.original_name || path.basename(filePath)}" успешно обработан. Создано ${processedChunks} чанков.`,
        chunksCount: processedChunks
      };

    } catch (error) {
      console.error(`❌ Ошибка автоматической обработки документа ${documentId}:`, error);
      
      // Обновляем статус с ошибкой
      const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
      await pool.query(
        "UPDATE documents SET processed = false, error_message = $1 WHERE id = $1",
        [errorMessage, documentId]
      );

      return {
        success: false,
        message: `Системная ошибка: ${errorMessage}`
      };
    }
  }

  /**
   * Разбивает текст на чанки
   */
  private splitIntoChunks(content: string, chunkSize = 400, overlap = 50): string[] {
    const chunks: string[] = [];
    let start = 0;
    while (start < content.length) {
      const end = Math.min(start + chunkSize, content.length);
      chunks.push(content.slice(start, end));
      start += chunkSize - overlap;
    }
    return chunks;
  }

  /**
   * Сохраняет чанк в базу данных
   */
  private async saveChunk(content: string, documentId: number, filename: string, type: string): Promise<void> {
    // Определяем source_ref в зависимости от типа файла
    let sourceRef = '';
    switch (type) {
      case 'markdown':
        sourceRef = 'абзац';
        break;
      case 'excel':
        sourceRef = 'лист';
        break;
      case 'word':
        sourceRef = 'страница';
        break;
      case 'powerpoint':
        sourceRef = 'слайд';
        break;
      case 'pdf':
        sourceRef = 'стр.';
        break;
      default:
        sourceRef = 'часть';
    }

    // Сохраняем в базу
    await pool.query(
      "INSERT INTO instruction_chunks (filename, chunk_index, content, type, source_ref) VALUES ($1, $2, $3, $4, $5)",
      [filename, 0, content, type, sourceRef]
    );
  }

  /**
   * Обрабатывает все необработанные документы
   */
  async processAllUnprocessedDocuments(): Promise<{
    success: boolean;
    processed: number;
    errors: number;
    message: string;
  }> {
    try {
      console.log("🔄 Обработка всех необработанных документов...");

      // Получаем все необработанные документы
      const docsResult = await pool.query(`
        SELECT id, filename, type, original_name 
        FROM documents 
        WHERE processed IS NULL OR processed = false
        ORDER BY uploaded_at ASC
      `);

      if (docsResult.rows.length === 0) {
        return {
          success: true,
          processed: 0,
          errors: 0,
          message: "Нет необработанных документов"
        };
      }

      console.log(`📄 Найдено ${docsResult.rows.length} необработанных документов`);

      let processed = 0;
      let errors = 0;

      for (const doc of docsResult.rows) {
        const result = await this.processNewDocument(doc.id);
        if (result.success) {
          processed++;
        } else {
          errors++;
          console.error(`❌ Ошибка обработки документа ${doc.original_name}: ${result.message}`);
        }
      }

      const message = `Обработка завершена. Успешно: ${processed}, ошибок: ${errors}`;
      console.log(`✅ ${message}`);

      return {
        success: true,
        processed,
        errors,
        message
      };

    } catch (error) {
      console.error("❌ Ошибка массовой обработки документов:", error);
      const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
      return {
        success: false,
        processed: 0,
        errors: 0,
        message: `Системная ошибка: ${errorMessage}`
      };
    }
  }

  /**
   * Проверяет статус обработки документа
   */
  async getDocumentStatus(documentId: number): Promise<{
    processed: boolean;
    processedAt?: Date;
    errorMessage?: string;
    chunksCount?: number;
  }> {
    try {
      const result = await pool.query(`
        SELECT d.processed, d.processed_at, d.error_message,
               COUNT(ic.id) as chunks_count
        FROM documents d
        LEFT JOIN instruction_chunks ic ON ic.filename = d.filename
        WHERE d.id = $1
        GROUP BY d.id, d.processed, d.processed_at, d.error_message
      `, [documentId]);

      if (result.rows.length === 0) {
        throw new Error(`Документ с ID ${documentId} не найден`);
      }

      const doc = result.rows[0];
      return {
        processed: doc.processed || false,
        processedAt: doc.processed_at,
        errorMessage: doc.error_message,
        chunksCount: parseInt(doc.chunks_count) || 0
      };

    } catch (error) {
      console.error(`❌ Ошибка получения статуса документа ${documentId}:`, error);
      const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
      throw new Error(errorMessage);
    }
  }
}

// Экспортируем экземпляр для использования
export const autoDocumentProcessor = new AutoDocumentProcessor();
