import pool from './db';

async function setupProcessingFields() {
  try {
    console.log("🔧 Настройка полей для отслеживания обработки документов...");

    // Выполняем SQL команды напрямую
    const commands = [
      "ALTER TABLE documents ADD COLUMN IF NOT EXISTS processed BOOLEAN DEFAULT NULL",
      "ALTER TABLE documents ADD COLUMN IF NOT EXISTS processed_at TIMESTAMP DEFAULT NULL",
      "ALTER TABLE documents ADD COLUMN IF NOT EXISTS error_message TEXT DEFAULT NULL",
      "CREATE INDEX IF NOT EXISTS idx_documents_processed ON documents(processed) WHERE processed IS NULL OR processed = false",
      "CREATE INDEX IF NOT EXISTS idx_documents_processed_at ON documents(processed_at)"
    ];

    console.log(`📝 Найдено ${commands.length} SQL команд для выполнения`);

    // Выполняем каждую команду
    for (let i = 0; i < commands.length; i++) {
      const command = commands[i];
      
      try {
        console.log(`🔄 Выполняю команду ${i + 1}/${commands.length}...`);
        console.log(`   SQL: ${command.substring(0, 60)}...`);
        await pool.query(command);
        console.log(`✅ Команда ${i + 1} выполнена успешно`);
              } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
          console.log(`⚠️ Ошибка в команде ${i + 1}: ${errorMessage}`);
          // Продолжаем выполнение других команд
        }
    }

    // Обновляем существующие документы, помечая их как обработанные
    console.log("\n🔄 Обновляю статус существующих документов...");
    try {
      const updateResult = await pool.query(`
        UPDATE documents 
        SET processed = true, 
            processed_at = uploaded_at
        WHERE id IN (
            SELECT DISTINCT d.id 
            FROM documents d 
            INNER JOIN instruction_chunks ic ON ic.filename = d.filename
        )
      `);
      console.log(`✅ Обновлено ${updateResult.rowCount} документов`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
      console.log(`⚠️ Ошибка обновления статуса: ${errorMessage}`);
    }

    // Проверяем результат
    console.log("\n📊 Проверяем текущий статус документов...");
    const statusResult = await pool.query(`
      SELECT 
        COUNT(*) as total_documents,
        COUNT(CASE WHEN processed = true THEN 1 END) as processed_documents,
        COUNT(CASE WHEN processed = false THEN 1 END) as failed_documents,
        COUNT(CASE WHEN processed IS NULL THEN 1 END) as unprocessed_documents
      FROM documents
    `);

    const status = statusResult.rows[0];
    console.log(`\n📈 Статистика документов:`);
    console.log(`   • Всего документов: ${status.total_documents}`);
    console.log(`   • Обработано: ${status.processed_documents}`);
    console.log(`   • С ошибками: ${status.failed_documents}`);
    console.log(`   • Не обработано: ${status.unprocessed_documents}`);

    console.log("\n✅ Настройка полей обработки завершена!");
    
    // Закрываем соединение с базой
    await pool.end();

  } catch (error) {
    console.error("❌ Ошибка настройки полей обработки:", error);
    process.exit(1);
  }
}

// Запускаем настройку
setupProcessingFields();
