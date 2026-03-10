import pool from "./src/utils/db";

async function testDatabaseConnection() {
  try {
    console.log("🔍 Тестирование подключения к базе данных...");
    
    // Проверяем подключение
    const client = await pool.connect();
    console.log("✅ Подключение к базе данных успешно");
    
    // Проверяем таблицу instruction_chunks
    const result = await client.query("SELECT COUNT(*) FROM instruction_chunks");
    console.log(`📊 Количество чанков в базе: ${result.rows[0].count}`);
    
    // Проверяем наличие эмбеддингов
    const embeddingResult = await client.query("SELECT COUNT(*) FROM instruction_chunks WHERE embedding IS NOT NULL");
    console.log(`🔢 Количество чанков с эмбеддингами: ${embeddingResult.rows[0].count}`);
    
    client.release();
    console.log("✅ Тест базы данных завершен успешно");
    
  } catch (error) {
    console.error("❌ Ошибка при тестировании базы данных:", error);
  } finally {
    await pool.end();
  }
}

testDatabaseConnection();
