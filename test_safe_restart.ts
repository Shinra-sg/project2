import { restartManager } from './src/utils/restartManager';

async function testSafeRestart() {
  try {
    console.log("🧪 Тестирование безопасной перезагрузки...\n");

    // 1. Проверяем текущий статус системы
    console.log("1. Проверка текущего статуса системы:");
    const status = await restartManager.checkProjectStatus();
    console.log(`   ${status.message}`);
    if (status.processes.length > 0) {
      status.processes.forEach((proc, index) => {
        console.log(`   Процесс ${index + 1}: PID ${proc.pid} - ${proc.command}`);
      });
    }
    console.log();

    // 2. Тестируем безопасную перезагрузку
    console.log("2. Тестирование безопасной перезагрузки:");
    console.log("   🚀 Запускаю безопасную перезагрузку (админ бот останется активным)...");
    
    const restartResult = await restartManager.safeRestart();
    console.log(`   Результат: ${restartResult.message}`);
    if (restartResult.processId) {
      console.log(`   PID нового процесса: ${restartResult.processId}`);
    }
    console.log();

    // 3. Проверяем статус после перезагрузки
    console.log("3. Проверка статуса после перезагрузки:");
    await new Promise(resolve => setTimeout(resolve, 5000)); // Ждем запуска
    
    const finalStatus = await restartManager.checkProjectStatus();
    console.log(`   ${finalStatus.message}`);
    if (finalStatus.processes.length > 0) {
      finalStatus.processes.forEach((proc, index) => {
        console.log(`   Процесс ${index + 1}: PID ${proc.pid} - ${proc.command}`);
      });
    }

    console.log("\n✅ Тестирование безопасной перезагрузки завершено!");
    
  } catch (error) {
    console.error("❌ Ошибка тестирования:", error);
  }
}

// Запускаем тестирование
testSafeRestart();
