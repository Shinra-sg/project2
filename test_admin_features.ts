import { autoDocumentProcessor } from './src/utils/autoProcessDocuments';
import { restartManager } from './src/utils/restartManager';
import pool from './src/utils/db';

async function testAdminFeatures() {
  try {
    console.log("🧪 Тестирование функций админ бота...\n");

    // 1. Тестируем автоматическую обработку документов
    console.log("1. Тестирование автоматической обработки документов:");
    const status = await autoDocumentProcessor.getDocumentStatus(2);
    console.log(`   Статус документа ID 2: ${status.processed ? 'Обработан' : 'Не обработан'}`);
    if (status.processedAt) {
      console.log(`   Время обработки: ${status.processedAt}`);
    }
    if (status.chunksCount) {
      console.log(`   Количество чанков: ${status.chunksCount}`);
    }
    console.log();

    // 2. Тестируем менеджер перезапуска
    console.log("2. Тестирование менеджера перезапуска:");
    const systemStatus = await restartManager.checkProjectStatus();
    console.log(`   Статус системы: ${systemStatus.message}`);
    console.log(`   Процессов запущено: ${systemStatus.processes.length}`);
    console.log();

    // 3. Тестируем массовую обработку
    console.log("3. Тестирование массовой обработки:");
    const processResult = await autoDocumentProcessor.processAllUnprocessedDocuments();
    console.log(`   Результат: ${processResult.message}`);
    console.log(`   Обработано: ${processResult.processed}, ошибок: ${processResult.errors}`);
    console.log();

    // 4. Проверяем статистику документов
    console.log("4. Статистика документов:");
    const statsResult = await pool.query(`
      SELECT 
        COUNT(*) as total,
        COUNT(CASE WHEN processed = true THEN 1 END) as processed,
        COUNT(CASE WHEN processed = false THEN 1 END) as failed,
        COUNT(CASE WHEN processed IS NULL THEN 1 END) as unprocessed
      FROM documents
    `);
    
    const stats = statsResult.rows[0];
    console.log(`   Всего: ${stats.total}`);
    console.log(`   Обработано: ${stats.processed}`);
    console.log(`   С ошибками: ${stats.failed}`);
    console.log(`   Не обработано: ${stats.unprocessed}`);

    console.log("\n✅ Тестирование функций админ бота завершено!");
    
    // Закрываем соединение с базой
    await pool.end();

  } catch (error) {
    console.error("❌ Ошибка тестирования:", error);
    process.exit(1);
  }
}

// Запускаем тестирование
testAdminFeatures();
