import { execSync } from "child_process";
import pool from "./db";
import { spawn } from "child_process";

async function startWithCleanup() {
  try {
    console.log("🚀 Запуск системы с автоматической очисткой...\n");
    
    // 0. Проверяем уже запущенные процессы
    console.log("0. Проверка уже запущенных процессов...");
    try {
      // Исключаем текущий процесс из проверки
      const currentPid = process.pid;
      const runningProcesses = execSync(`ps aux | grep -E '(ts-node.*src|node.*src)' | grep -v grep | grep -v ${currentPid} | wc -l`, { 
        encoding: 'utf8',
        stdio: 'pipe'
      }).trim();
      
      const processCount = parseInt(runningProcesses);
      if (processCount > 0) {
        console.log(`   ⚠️ Найдено ${processCount} уже запущенных процессов`);
        console.log("   🛑 Останавливаю существующие процессы...");
        
        // Останавливаем только процессы, которые НЕ являются текущим
        try {
          execSync(`pkill -f "ts-node.*src"`, { stdio: 'ignore' });
          execSync(`pkill -f "node.*src"`, { stdio: 'ignore' });
          console.log("   ✅ Существующие процессы остановлены");
          
          // Ждем завершения процессов
          await new Promise(resolve => setTimeout(resolve, 3000));
        } catch (e) {
          console.log("   ℹ️ Ошибка остановки процессов (возможно уже остановлены)");
        }
      } else {
        console.log("   ✅ Запущенных процессов не найдено");
      }
    } catch (e) {
      console.log("   ℹ️ Не удалось проверить запущенные процессы");
    }
    
    // 1. Установка Python зависимостей
    console.log("\n1. Установка Python зависимостей...");
    try {
      execSync("npm run install:python-deps", { stdio: 'inherit' });
      console.log("✅ Python зависимости установлены");
    } catch (e) {
      console.log("⚠️ Ошибка установки Python зависимостей (возможно уже установлены):", e);
    }
    
    // 2. Запуск PostgreSQL
    console.log("\n2. Запуск PostgreSQL...");
    try {
      execSync("brew services start postgresql@14", { stdio: 'inherit' });
      console.log("✅ PostgreSQL запущен");
    } catch (e) {
      console.log("⚠️ PostgreSQL уже запущен или ошибка запуска");
    }
    
    // 3. Проверка и очистка дубликатов
    console.log("\n3. Проверка дубликатов в базе данных...");
    const duplicatesResult = await pool.query(`
      SELECT COUNT(*) as total, COUNT(DISTINCT content) as unique_count 
      FROM instruction_chunks
    `);
    
    const total = parseInt(duplicatesResult.rows[0].total);
    const unique = parseInt(duplicatesResult.rows[0].unique_count);
    
    if (total > 0) {
      console.log(`   Найдено записей: ${total}, уникальных: ${unique}`);
      
      if (total > unique) {
        console.log("   🧹 Обнаружены дубликаты, выполняем очистку...");
        await cleanDuplicates();
      } else {
        console.log("   ✅ Дубликатов не найдено");
      }
    } else {
      console.log("   📝 Таблица пуста, пропускаем очистку");
    }
    
    // 4. Запуск парсера
    console.log("\n4. Запуск парсера документов...");
    try {
      execSync("ts-node src/data/loadAll.ts", { stdio: 'inherit' });
      console.log("✅ Парсер завершен");
    } catch (e) {
      console.log("❌ Ошибка парсера:", e);
    }
    
    // 4.5. Настройка аналитики
    console.log("\n4.5. Настройка аналитики...");
    try {
      execSync("ts-node src/utils/setupAnalytics.ts", { stdio: 'inherit' });
      console.log("✅ Аналитика настроена");
    } catch (e) {
      console.log("❌ Ошибка настройки аналитики:", e);
    }
    
    // 4.6. Настройка доступа к документам
    console.log("\n4.6. Настройка доступа к документам...");
    try {
      execSync("ts-node src/utils/setupDocumentAccess.ts", { stdio: 'inherit' });
      console.log("✅ Доступ к документам настроен");
    } catch (e) {
      console.log("❌ Ошибка настройки доступа к документам:", e);
    }
    
    // 4.7. Настройка админов
    console.log("\n4.7. Настройка админов...");
    try {
      execSync("ts-node src/utils/setupAdminsTable.ts", { stdio: 'inherit' });
      console.log("✅ Админы настроены");
    } catch (e) {
      console.log("❌ Ошибка настройки админов:", e);
    }
    
    // 5. Генерация эмбеддингов
    console.log("\n5. Генерация эмбеддингов...");
    try {
      execSync("python3 generate_embeddings.py", { stdio: 'inherit' });
      console.log("✅ Эмбеддинги сгенерированы");
    } catch (e) {
      console.log("❌ Ошибка генерации эмбеддингов:", e);
    }
    
    // 6. Тест базы данных
    console.log("\n6. Тестирование базы данных...");
    try {
      execSync("ts-node src/utils/testDb.ts", { stdio: 'inherit' });
      console.log("✅ Тест базы данных пройден");
    } catch (e) {
      console.log("❌ Ошибка теста базы данных:", e);
    }
    
    // 7. Запуск ботов
    console.log("\n7. Запуск ботов...");
    try {
      // НЕ запускаем админ-бот автоматически - он должен запускаться отдельно
      console.log("   ℹ️ Админ-бот не запускается автоматически (запустите отдельно командой: npm run start:admin)");
      
      // Запускаем основной бот
      const mainBot = spawn("ts-node", ["src/index.ts"], { 
        stdio: 'inherit',
        detached: true 
      });
      mainBot.unref();
      console.log("   ✅ Основной бот запущен");
      
      // Ждем немного
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Запускаем дашборд
      const dashboard = spawn("ts-node", ["src/dashboard/dashboard.ts"], { 
        stdio: 'inherit',
        detached: true 
      });
      dashboard.unref();
      console.log("   ✅ Дашборд запущен");
      
    } catch (e) {
      console.log("❌ Ошибка запуска ботов:", e);
    }
    
    console.log("\n🎉 Система успешно запущена!");
    console.log("📊 Статистика:");
    console.log("🌐 Доступные сервисы:");
    console.log("   🤖 Основной бот: http://localhost:3000");
    console.log("   👑 Админ-бот: http://localhost:3000");
    console.log("   📊 Дашборд: http://localhost:3001");
    
    const finalResult = await pool.query(`
      SELECT 
        COUNT(*) as total_chunks,
        COUNT(CASE WHEN embedding IS NOT NULL THEN 1 END) as with_embeddings,
        COUNT(CASE WHEN embedding IS NULL THEN 1 END) as without_embeddings
      FROM instruction_chunks
    `);
    
    const stats = finalResult.rows[0];
    console.log(`   📄 Всего чанков: ${stats.total_chunks}`);
    console.log(`   🔢 С эмбеддингами: ${stats.with_embeddings}`);
    console.log(`   ⚠️ Без эмбеддингов: ${stats.without_embeddings}`);
    
  } catch (error) {
    console.error("❌ Ошибка при запуске системы:", error);
  } finally {
    await pool.end();
  }
}

async function cleanDuplicates() {
  try {
    console.log("   🧹 Очистка дубликатов...");
    
    // Создаем временную таблицу с уникальными записями
    await pool.query(`
      CREATE TEMP TABLE temp_unique_chunks AS
      SELECT DISTINCT ON (content) 
        id,
        content,
        filename,
        chunk_index,
        type,
        source_ref,
        embedding
      FROM instruction_chunks
      ORDER BY content, id
    `);
    
    const uniqueResult = await pool.query("SELECT COUNT(*) FROM temp_unique_chunks");
    const uniqueCount = parseInt(uniqueResult.rows[0].count);
    
    // Очищаем основную таблицу
    await pool.query("DELETE FROM instruction_chunks");
    
    // Вставляем уникальные записи обратно
    await pool.query(`
      INSERT INTO instruction_chunks (id, content, filename, chunk_index, type, source_ref, embedding)
      SELECT id, content, filename, chunk_index, type, source_ref, embedding
      FROM temp_unique_chunks
    `);
    
    // Пересоздаем индексы
    await pool.query("REINDEX TABLE instruction_chunks");
    
    console.log(`   ✅ Очищено дубликатов, осталось ${uniqueCount} уникальных записей`);
    
  } catch (error) {
    console.error("   ❌ Ошибка при очистке дубликатов:", error);
  }
}

// Запускаем систему
startWithCleanup(); 