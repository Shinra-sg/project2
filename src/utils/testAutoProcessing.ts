import { autoDocumentProcessor } from './autoProcessDocuments';
import { restartManager } from './restartManager';
import pool from './db';

async function testAutoProcessing() {
  try {
    console.log("🧪 Тестирование автоматической обработки документов...\n");

    // 1. Проверяем статус системы
    console.log("1. Проверка статуса системы:");
    const status = await restartManager.checkProjectStatus();
    console.log(`   ${status.message}`);
    if (status.processes.length > 0) {
      status.processes.forEach((proc, index) => {
        console.log(`   Процесс ${index + 1}: PID ${proc.pid}`);
      });
    }
    console.log();

    // 2. Проверяем документы в базе
    console.log("2. Проверка документов в базе:");
    const docsResult = await pool.query(`
      SELECT 
        COUNT(*) as total,
        COUNT(CASE WHEN processed = true THEN 1 END) as processed,
        COUNT(CASE WHEN processed = false THEN 1 END) as failed,
        COUNT(CASE WHEN processed IS NULL THEN 1 END) as unprocessed
      FROM documents
    `);
    
    const docs = docsResult.rows[0];
    console.log(`   Всего документов: ${docs.total}`);
    console.log(`   Обработано: ${docs.processed}`);
    console.log(`   С ошибками: ${docs.failed}`);
    console.log(`   Не обработано: ${docs.unprocessed}`);
    console.log();

    // 3. Показываем детали необработанных документов
    if (docs.unprocessed > 0) {
      console.log("3. Детали необработанных документов:");
      const unprocessedResult = await pool.query(`
        SELECT id, original_name, filename, type, uploaded_at, error_message
        FROM documents 
        WHERE processed IS NULL OR processed = false
        ORDER BY uploaded_at DESC
        LIMIT 5
      `);
      
      unprocessedResult.rows.forEach((doc, index) => {
        console.log(`   ${index + 1}. ID: ${doc.id}`);
        console.log(`      Название: ${doc.original_name || doc.filename}`);
        console.log(`      Тип: ${doc.type}`);
        console.log(`      Загружен: ${doc.uploaded_at}`);
        if (doc.error_message) {
          console.log(`      Ошибка: ${doc.error_message}`);
        }
        console.log();
      });
    }

    // 4. Тестируем обработку всех необработанных документов
    if (docs.unprocessed > 0) {
      console.log("4. Тестирование массовой обработки:");
      console.log("   Запускаю обработку всех необработанных документов...");
      
      const processResult = await autoDocumentProcessor.processAllUnprocessedDocuments();
      
      if (processResult.success) {
        console.log(`   ✅ ${processResult.message}`);
        console.log(`   Обработано: ${processResult.processed}, ошибок: ${processResult.errors}`);
      } else {
        console.log(`   ❌ ${processResult.message}`);
      }
      console.log();
    }

    // 5. Финальная проверка статуса
    console.log("5. Финальная проверка статуса:");
    const finalResult = await pool.query(`
      SELECT 
        COUNT(*) as total,
        COUNT(CASE WHEN processed = true THEN 1 END) as processed,
        COUNT(CASE WHEN processed = false THEN 1 END) as failed,
        COUNT(CASE WHEN processed IS NULL THEN 1 END) as unprocessed
      FROM documents
    `);
    
    const final = finalResult.rows[0];
    console.log(`   Всего документов: ${final.total}`);
    console.log(`   Обработано: ${final.processed}`);
    console.log(`   С ошибками: ${final.failed}`);
    console.log(`   Не обработано: ${final.unprocessed}`);

    console.log("\n✅ Тестирование завершено!");
    
    // Закрываем соединение с базой
    await pool.end();

  } catch (error) {
    console.error("❌ Ошибка тестирования:", error);
    process.exit(1);
  }
}

// Запускаем тестирование
testAutoProcessing();
