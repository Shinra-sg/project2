import { restartManager } from './src/utils/restartManager';

async function testRestartFunction() {
  try {
    console.log("🧪 Тестирование исправленной функции полной перезагрузки...\n");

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

    // 2. Тестируем принудительную остановку
    console.log("2. Тестирование принудительной остановки:");
    console.log("   ⚠️ Внимание! Это остановит все процессы проекта!");
    
    const stopResult = await restartManager.forceStop();
    console.log(`   Результат: ${stopResult.message}`);
    console.log(`   Остановлено процессов: ${stopResult.stoppedProcesses}`);
    console.log();

    // 3. Проверяем статус после остановки
    console.log("3. Проверка статуса после остановки:");
    const statusAfterStop = await restartManager.checkProjectStatus();
    console.log(`   ${statusAfterStop.message}`);
    console.log();

    // 4. Тестируем полную перезагрузку
    console.log("4. Тестирование полной перезагрузки:");
    console.log("   ⚠️ Внимание! Это запустит clean start!");
    
    const restartResult = await restartManager.fullRestart();
    console.log(`   Результат: ${restartResult.message}`);
    if (restartResult.processId) {
      console.log(`   PID нового процесса: ${restartResult.processId}`);
    }
    console.log();

    // 5. Финальная проверка статуса
    console.log("5. Финальная проверка статуса:");
    await new Promise(resolve => setTimeout(resolve, 5000)); // Ждем запуска
    
    const finalStatus = await restartManager.checkProjectStatus();
    console.log(`   ${finalStatus.message}`);
    if (finalStatus.processes.length > 0) {
      finalStatus.processes.forEach((proc, index) => {
        console.log(`   Процесс ${index + 1}: PID ${proc.pid} - ${proc.command}`);
      });
    }

    console.log("\n✅ Тестирование функции перезагрузки завершено!");
    
  } catch (error) {
    console.error("❌ Ошибка тестирования:", error);
  }
}

// Запускаем тестирование
testRestartFunction();
