import { execSync, spawn } from 'child_process';
import path from 'path';
import fs from 'fs';

export class RestartManager {
  private confirmationKey = "0000";

  /**
   * Проверяет ключ подтверждения
   */
  private checkConfirmation(key: string): boolean {
    return key === this.confirmationKey;
  }

  /**
   * Полная перезагрузка проекта
   */
  async fullRestart(confirmationKey?: string): Promise<{
    success: boolean;
    message: string;
    processId?: number;
  }> {
    // Проверяем ключ подтверждения
    if (!confirmationKey || !this.checkConfirmation(confirmationKey)) {
      return {
        success: false,
        message: "❌ Неверный ключ подтверждения. Используйте ключ 0000 для перезагрузки."
      };
    }

    try {
      console.log("🔄 Начинаю полную перезагрузку проекта...");

      // 1. Останавливаем текущие процессы
      await this.stopCurrentProcesses();

      // 2. Проверяем, что все процессы остановлены
      await this.ensureAllProcessesStopped();

      // 3. Запускаем clean start
      const result = await this.startWithCleanup();

      if (result.success) {
        return {
          success: true,
          message: "✅ Проект успешно перезапущен",
          processId: result.processId
        };
      } else {
        return {
          success: false,
          message: `❌ Ошибка перезагрузки: ${result.message}`
        };
      }

    } catch (error) {
      console.error("❌ Ошибка полной перезагрузки:", error);
      return {
        success: false,
        message: `Системная ошибка: ${error instanceof Error ? error.message : 'Неизвестная ошибка'}`
      };
    }
  }

  /**
   * Безопасная перезагрузка без остановки админ бота
   */
  async safeRestart(confirmationKey?: string): Promise<{
    success: boolean;
    message: string;
    processId?: number;
  }> {
    // Проверяем ключ подтверждения
    if (!confirmationKey || !this.checkConfirmation(confirmationKey)) {
      return {
        success: false,
        message: "❌ Неверный ключ подтверждения. Используйте ключ 0000 для перезагрузки."
      };
    }

    try {
      console.log("🔄 Начинаю безопасную перезагрузку проекта...");

      // 1. Останавливаем только основные процессы (НЕ админ бота)
      await this.stopMainProcessesOnly();

      // 2. Запускаем clean start
      const result = await this.startWithCleanup();

      if (result.success) {
        return {
          success: true,
          message: "✅ Проект успешно перезапущен (админ бот остался активным)",
          processId: result.processId
        };
      } else {
        return {
          success: false,
          message: `❌ Ошибка перезагрузки: ${result.message}`
        };
      }

    } catch (error) {
      console.error("❌ Ошибка безопасной перезагрузки:", error);
      return {
        success: false,
        message: `Системная ошибка: ${error instanceof Error ? error.message : 'Неизвестная ошибка'}`
      };
    }
  }

  /**
   * Останавливает текущие процессы проекта
   */
  private async stopCurrentProcesses(): Promise<void> {
    try {
      console.log("🛑 Останавливаю текущие процессы...");
      
      // Останавливаем все Node.js процессы проекта, НО НЕ админ бота
      // Используем try-catch для каждой команды, так как pkill может не найти процессы
      this.safeKillProcesses([
        'ts-node.*src/index.ts',
        'ts-node.*src/dashboard',
        'node.*src/index.ts',
        'node.*src/dashboard'
      ]);
      
      // Ждем немного для завершения процессов
      await new Promise(resolve => setTimeout(resolve, 3000));
      
      console.log("✅ Процессы остановлены");
    } catch (error) {
      console.log("⚠️ Ошибка остановки процессов (возможно уже остановлены):", error);
    }
  }

  /**
   * Безопасно останавливает процессы по паттерну
   */
  private safeKillProcesses(patterns: string[]): void {
    patterns.forEach(pattern => {
      try {
        execSync(`pkill -f '${pattern}'`, { stdio: 'ignore' });
        console.log(`   🛑 Команда остановки выполнена: ${pattern}`);
      } catch (error) {
        // pkill возвращает статус 1, если не находит процессы - это нормально
        console.log(`   ℹ️ Процессы не найдены для паттерна: ${pattern}`);
      }
    });
  }

  /**
   * Останавливает только основные процессы (НЕ админ бота)
   */
  private async stopMainProcessesOnly(): Promise<void> {
    try {
      console.log("🛑 Останавливаю только основные процессы проекта...");
      
      // Останавливаем только основные процессы, НЕ админ бота
      this.safeKillProcesses([
        'ts-node.*src/data',
        'ts-node.*src/utils/startWithCleanup',
        'ts-node.*src/index.ts',
        'node.*src/data',
        'node.*src/utils/startWithCleanup',
        'node.*src/index.ts'
      ]);
      
      // Ждем немного для завершения процессов
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      console.log("✅ Основные процессы остановлены");
    } catch (error) {
      console.log("⚠️ Ошибка остановки основных процессов:", error);
    }
  }

  /**
   * Дополнительная проверка - убеждаемся, что все процессы остановлены
   */
  private async ensureAllProcessesStopped(): Promise<void> {
    let attempts = 0;
    const maxAttempts = 5;
    
    while (attempts < maxAttempts) {
      attempts++;
      
      // Ищем процессы проекта, НО ИГНОРИРУЕМ админ бот
      const processes = this.findProjectProcesses();
      const nonAdminProcesses = processes.filter(proc => 
        !proc.command.includes('admin-bot') && 
        !proc.command.includes('adminBot')
      );
      
      if (nonAdminProcesses.length === 0) {
        console.log("✅ Все основные процессы остановлены");
        return;
      }
      
      console.log(`⚠️ Найдено ${nonAdminProcesses.length} активных процессов, попытка ${attempts}/${maxAttempts}`);
      nonAdminProcesses.forEach((proc, index) => {
        console.log(`   Процесс ${index + 1}: PID ${proc.pid} - ${proc.command}`);
      });
      
      if (attempts < maxAttempts) {
        console.log("   🛑 Принудительно останавливаю процессы...");
        
        // Принудительно останавливаем процессы
        nonAdminProcesses.forEach(proc => {
          try {
            execSync(`kill -9 ${proc.pid}`, { stdio: 'ignore' });
            console.log(`   🛑 Принудительно остановлен процесс ${proc.pid}`);
          } catch (error) {
            console.log(`   ⚠️ Не удалось остановить процесс ${proc.pid}`);
          }
        });
        
        // Ждем немного
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
    
    console.log("⚠️ Не удалось остановить все процессы после 5 попыток");
  }

  /**
   * Запускает проект с полной очисткой
   */
  private async startWithCleanup(): Promise<{
    success: boolean;
    message: string;
    processId?: number;
  }> {
    try {
      console.log("🚀 Запускаю проект с полной очисткой...");

      // Запускаем clean start в фоновом режиме
      const child = spawn('ts-node', ['src/utils/startWithCleanup.ts'], {
        cwd: process.cwd(),
        stdio: 'pipe',
        detached: true
      });

      // Сохраняем PID для возможного управления процессом
      const processId = child.pid;

      // Ждем немного для проверки успешного запуска
      await new Promise(resolve => setTimeout(resolve, 5000));

      // Проверяем, что процесс все еще работает
      if (child.killed) {
        return {
          success: false,
          message: "Процесс запуска был завершен"
        };
      }

      console.log(`✅ Проект запущен с PID: ${processId}`);

      return {
        success: true,
        message: "Проект успешно запущен",
        processId
      };

    } catch (error) {
      console.error("❌ Ошибка запуска clean start:", error);
      return {
        success: false,
        message: `Ошибка запуска: ${error instanceof Error ? error.message : 'Неизвестная ошибка'}`
      };
    }
  }

  /**
   * Проверяет статус проекта
   */
  async checkProjectStatus(): Promise<{
    isRunning: boolean;
    processes: Array<{ pid: number; command: string }>;
    message: string;
  }> {
    try {
      // Ищем процессы проекта
      const processes = this.findProjectProcesses();
      
      if (processes.length === 0) {
        return {
          isRunning: false,
          processes: [],
          message: "Проект не запущен"
        };
      }

      return {
        isRunning: true,
        processes,
        message: `Проект запущен (${processes.length} процессов)`
      };

    } catch (error) {
      console.error("❌ Ошибка проверки статуса:", error);
      return {
        isRunning: false,
        processes: [],
        message: `Ошибка проверки: ${error instanceof Error ? error.message : 'Неизвестная ошибка'}`
      };
    }
  }

  /**
   * Находит процессы проекта
   */
  private findProjectProcesses(): Array<{ pid: number; command: string }> {
    try {
      // Ищем процессы более точно, ИСКЛЮЧАЯ админ бот
      const patterns = [
        'ts-node.*src/index.ts',
        'ts-node.*src/dashboard',
        'node.*src/index.ts',
        'node.*src/dashboard'
      ];
      
      const processes: Array<{ pid: number; command: string }> = [];
      
      patterns.forEach(pattern => {
        try {
          const output = execSync(`ps aux | grep -E '${pattern}' | grep -v grep`, { 
            encoding: 'utf8',
            stdio: 'pipe'
          });

          const lines = output.trim().split('\n');
          lines.forEach(line => {
            if (line.trim()) {
              const parts = line.trim().split(/\s+/);
              if (parts.length >= 2) {
                const pid = parseInt(parts[1]);
                const command = parts.slice(10).join(' ');
                // Исключаем админ бот
                if (!isNaN(pid) && 
                    !processes.some(p => p.pid === pid) && 
                    !command.includes('admin-bot') && 
                    !command.includes('adminBot')) {
                  processes.push({ pid, command });
                }
              }
            }
          });
        } catch (error) {
          // Игнорируем ошибки для отдельных паттернов
        }
      });

      return processes;
    } catch (error) {
      return [];
    }
  }

  /**
   * Принудительно останавливает проект
   */
  async forceStop(): Promise<{
    success: boolean;
    message: string;
    stoppedProcesses: number;
  }> {
    try {
      console.log("🛑 Принудительная остановка проекта...");
      
      const processes = this.findProjectProcesses();
      let stoppedCount = 0;

      for (const process of processes) {
        try {
          execSync(`kill -9 ${process.pid}`, { stdio: 'ignore' });
          stoppedCount++;
          console.log(`🛑 Остановлен процесс ${process.pid}: ${process.command}`);
        } catch (error) {
          console.log(`⚠️ Не удалось остановить процесс ${process.pid}`);
        }
      }

      // Ждем завершения процессов
      await new Promise(resolve => setTimeout(resolve, 3000));

      // Дополнительная проверка
      await this.ensureAllProcessesStopped();

      return {
        success: true,
        message: `Проект остановлен. Остановлено процессов: ${stoppedCount}`,
        stoppedProcesses: stoppedCount
      };

    } catch (error) {
      console.error("❌ Ошибка принудительной остановки:", error);
      return {
        success: false,
        message: `Ошибка остановки: ${error instanceof Error ? error.message : 'Неизвестная ошибка'}`,
        stoppedProcesses: 0
      };
    }
  }
}

// Экспортируем экземпляр для использования
export const restartManager = new RestartManager();
