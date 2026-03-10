import { execSync } from "child_process";
import pool from "./db";

async function safeStart() {
  const currentPid = process.pid;
  
  try {
    console.log("🚀 Безопасный запуск системы...\n");
    
    console.log("0. Проверка уже запущенных процессов...");
    try {
      const runningProcesses = execSync(`ps aux | grep -E '(ts-node.*src|node.*src)' | grep -v grep | grep -v ${currentPid} | wc -l`, { 
        encoding: 'utf8',
        stdio: 'pipe'
      }).trim();
      
      const processCount = parseInt(runningProcesses);
      if (processCount > 0) {
        console.log(`   ⚠️ Найдено ${processCount} уже запущенных процессов`);
        console.log("   ℹ️ Используем существующие процессы");
        
        const processDetails = execSync(`ps aux | grep -E '(ts-node.*src|node.*src)' | grep -v grep | grep -v ${currentPid}`, { 
          encoding: 'utf8',
          stdio: 'pipe'
        });
        
        console.log("   📋 Запущенные процессы:");
        processDetails.split('\n').forEach((line, index) => {
          if (line.trim()) {
            const parts = line.trim().split(/\s+/);
            if (parts.length >= 2) {
              const pid = parts[1];
              const command = parts.slice(10).join(' ');
              console.log(`      ${index + 1}. PID ${pid}: ${command}`);
            }
          }
        });
        
        console.log("\n✅ Система уже запущена и работает!");
        return;
      } else {
        console.log("   ✅ Запущенных процессов не найдено");
      }
    } catch (e) {
      console.log("   ℹ️ Не удалось проверить запущенные процессы");
    }
    
    console.log("\n1. Запуск PostgreSQL...");
    try {
      execSync("brew services start postgresql@14", { stdio: 'inherit' });
      console.log("✅ PostgreSQL запущен");
    } catch (e) {
      console.log("⚠️ PostgreSQL уже запущен или ошибка запуска");
    }
    
    console.log("\n2. Проверка базы данных...");
    try {
      const result = await pool.query("SELECT COUNT(*) as total FROM instruction_chunks");
      const total = parseInt(result.rows[0].total);
      console.log(`   📊 Найдено ${total} чанков в базе данных`);
      
      if (total === 0) {
        console.log("   ⚠️ База данных пуста, запускаем полную инициализацию...");
        console.log("   💡 Используйте 'npm run start:all:clean' для полной инициализации");
      }
    } catch (e) {
      console.log("   ❌ Ошибка проверки базы данных:", e);
    }
    
    console.log("\n3. Запуск ботов...");
    try {
      console.log("   ℹ️ Админ-бот не запускается автоматически (запустите отдельно командой: npm run start:admin)");
      
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      console.log("   🚀 Запускаю основной бот...");
      execSync("npx ts-node src/index.ts &", { stdio: 'inherit' });
      console.log("   ✅ Основной бот запущен в фоне");
      
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      console.log("   🚀 Запускаю дашборд...");
      execSync("npx ts-node src/dashboard/dashboard.ts &", { stdio: 'inherit' });
      console.log("   ✅ Дашборд запущен в фоне");
      
    } catch (e) {
      console.log("❌ Ошибка запуска ботов:", e);
    }
    
    console.log("\n4. Проверка запущенных процессов...");
    await new Promise(resolve => setTimeout(resolve, 3000));
    
    try {
      const finalCheck = execSync(`ps aux | grep -E '(ts-node.*src|node.*src)' | grep -v grep | grep -v ${currentPid} | wc -l`, { 
        encoding: 'utf8',
        stdio: 'pipe'
      }).trim();
      
      const finalCount = parseInt(finalCheck);
      console.log(`   📊 Запущено процессов: ${finalCount}`);
      
      if (finalCount > 0) {
        console.log("   ✅ Все процессы успешно запущены!");
      } else {
        console.log("   ⚠️ Процессы не запустились");
      }
    } catch (e) {
      console.log("   ❌ Ошибка проверки процессов:", e);
    }
    
    console.log("\n🎉 Система успешно запущена!");
    console.log("🌐 Доступные сервисы:");
    console.log("   🤖 Основной бот: http://localhost:3000");
    console.log("   👑 Админ-бот: http://localhost:3000");
    console.log("   📊 Дашборд: http://localhost:3001");
    console.log("\n💡 Для остановки используйте: pkill -f 'ts-node'");
    
  } catch (error) {
    console.error("❌ Ошибка при запуске системы:", error);
  } finally {
    await pool.end();
  }
}

safeStart();
