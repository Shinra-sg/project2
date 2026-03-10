import { Telegraf, Context, Markup } from "telegraf";
import dotenv from "dotenv";
dotenv.config();
import path from "path";
import fs from "fs";
import pool from "../utils/db";
import adminIds from "./admin_ids.json";
import { 
  grantDocumentAccess, 
  revokeDocumentAccess, 
  getDocumentAccessList, 
  getAccessStatistics,
  getUserAccessibleDocuments,
  getUserInaccessibleDocuments,
  grantAccessToAllDocuments,
  revokeAccessFromAllDocuments,
  getAllUsersWithAccess,
  getAllUsersWithoutAccess
} from "../utils/documentAccess";
import { autoDocumentProcessor } from "../utils/autoProcessDocuments";
import { restartManager } from "../utils/restartManager";

const token = process.env.ADMIN_BOT_TOKEN;
if (!token) throw new Error("ADMIN_BOT_TOKEN is not defined in .env");

async function isAdminInDB(userId: number): Promise<boolean> {
  try {
    const res = await pool.query("SELECT id FROM admins WHERE user_id = $1", [userId]);
    return res.rows.length > 0;
  } catch (e) {
    console.error("Ошибка проверки админа в БД:", e);
    return false;
  }
}

async function addAdminByUsername(username: string): Promise<{ success: boolean; message: string }> {
  try {
    const cleanUsername = username.startsWith('@') ? username.slice(1) : username;
    if (!cleanUsername) {
      return { success: false, message: "Username не может быть пустым" };
    }

    const existingRes = await pool.query("SELECT id FROM admins WHERE username = $1", [cleanUsername]);
    if (existingRes.rows.length > 0) {
      return { success: false, message: `Админ с username @${cleanUsername} уже существует` };
    }

    await pool.query("INSERT INTO admins (username, user_id) VALUES ($1, $2)", [cleanUsername, null]);
    return { success: true, message: `Админ @${cleanUsername} успешно добавлен` };
  } catch (e) {
    console.error("Ошибка добавления админа:", e);
    return { success: false, message: "Ошибка при добавлении админа" };
  }
}

async function removeAdminByUsername(username: string): Promise<{ success: boolean; message: string }> {
  try {
    const cleanUsername = username.startsWith('@') ? username.slice(1) : username;
    if (!cleanUsername) {
      return { success: false, message: "Username не может быть пустым" };
    }

    const res = await pool.query("DELETE FROM admins WHERE username = $1 RETURNING id", [cleanUsername]);
    if (res.rows.length === 0) {
      return { success: false, message: `Админ с username @${cleanUsername} не найден` };
    }

    return { success: true, message: `Админ @${cleanUsername} успешно удален` };
  } catch (e) {
    console.error("Ошибка удаления админа:", e);
    return { success: false, message: "Ошибка при удалении админа" };
  }
}

async function listAdmins(): Promise<{ success: boolean; admins: any[]; message?: string }> {
  try {
    const res = await pool.query("SELECT username, user_id, created_at FROM admins ORDER BY created_at DESC");
    return { success: true, admins: res.rows };
  } catch (e) {
    console.error("Ошибка получения списка админов:", e);
    return { success: false, admins: [], message: "Ошибка при получении списка админов" };
  }
}

async function isAdminByUsername(username: string): Promise<boolean> {
  try {
    const cleanUsername = username.startsWith('@') ? username.slice(1) : username;
    const res = await pool.query("SELECT id FROM admins WHERE username = $1", [cleanUsername]);
    return res.rows.length > 0;
  } catch (e) {
    console.error("Ошибка проверки админа по username:", e);
    return false;
  }
}

async function updateAdminUserId(username: string, userId: number): Promise<void> {
  try {
    console.log(`🔄 Обновление user_id для @${username} на ${userId}`);
    const result = await pool.query("UPDATE admins SET user_id = $1 WHERE username = $2 RETURNING id", [userId, username]);
    if (result.rows.length > 0) {
      console.log(`✅ user_id обновлен для @${username}`);
    } else {
      console.log(`⚠️ Админ @${username} не найден в базе данных`);
    }
  } catch (e) {
    console.error("Ошибка обновления user_id админа:", e);
  }
}

function isAdmin(ctx: Context) {
  return ctx.from && adminIds.includes(ctx.from.id);
}

async function isAdminFromDB(ctx: Context): Promise<boolean> {
  if (!ctx.from) return false;
  
  console.log(`🔍 Проверка доступа для пользователя ID: ${ctx.from.id}, username: @${ctx.from.username || 'нет'}`);
  
  if (adminIds.includes(ctx.from.id)) {
    console.log(`✅ Доступ разрешен через admin_ids.json`);
    return true;
  }
  
  const dbResult = await isAdminInDB(ctx.from.id);
  console.log(`📊 Результат проверки в БД по user_id: ${dbResult ? '✅ Есть' : '❌ Нет'}`);
  
  if (!dbResult && ctx.from.username) {
    const usernameResult = await isAdminByUsername(ctx.from.username);
    console.log(`📊 Результат проверки в БД по username: ${usernameResult ? '✅ Есть' : '❌ Нет'}`);
    return usernameResult;
  }
  
  return dbResult;
}

const PAGE_SIZE = 10;

async function logAdminAction(ctx: Context, action: string, object_type: string, object_id: number | null, object_name: string | null, details: string = "") {
  try {
    await pool.query(
      `INSERT INTO admin_logs (admin_id, admin_username, action, object_type, object_id, object_name, details) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [ctx.from?.id, ctx.from?.username ?? null, action, object_type, object_id, object_name, details]
    );
  } catch (e) {
    console.error("Ошибка логирования действия:", e);
  }
}

export function startAdminBot() {
  const bot = new Telegraf(token as string);

  const confirmStates = new Map<number, { type: 'document' | 'category'; id: number; name: string }>();

  type AdminState = { step: string; action?: string };
  const adminStates = new Map<number, AdminState>();

  type AccessState = { 
    step: string; 
    action?: string; 
    documents?: any[]; 
    selectedDocId?: number; 
    accessList?: any[];
    selectedAccessId?: number;
  };
  const accessStates = new Map<number, AccessState>();

  type RestartState = { waitingForKey: boolean; restartType?: 'full' | 'safe' };
  const restartStates = new Map<number, RestartState>();

  const MAIN_MENU = Markup.keyboard([
    ["Загрузить документ", "Удалить документ", "Переместить документ"],
    ["Категории", "Список документов", "Поиск документов"],
    ["Управление админами", "Управление доступом", "Управление системой"]
  ]).resize();

  const ADMIN_MENU = Markup.keyboard([
    ["Добавить админа", "Удалить админа", "Список админов"],
    ["Назад в главное меню"]
  ]).resize();

  const ACCESS_MENU = Markup.keyboard([
    ["Предоставить доступ", "Отозвать доступ", "Список доступа"],
    ["Доступ ко всем документам", "Отозвать весь доступ", "Пользователи с доступом"],
    ["Пользователи без доступа", "Статистика доступа", "Обработать все документы"],
    ["Назад в главное меню"]
  ]).resize();

  const SYSTEM_MENU = Markup.keyboard([
    ["Статус системы", "Полная перезагрузка", "Безопасная перезагрузка"],
    ["Управление очередью", "Принудительная остановка"],
    ["Назад в главное меню"]
  ]).resize();

  const RESTART_CONFIRMATION_MENU = Markup.keyboard([
    ["Отмена"]
  ]).resize();

  bot.start(async (ctx: Context) => {
    if (ctx.from?.username) {
      await updateAdminUserId(ctx.from.username, ctx.from.id);
    }
    
    if (!(await isAdminFromDB(ctx))) {
      ctx.reply("⛔️ Доступ только для администраторов.");
      return;
    }
    
    ctx.reply(
      "👋 Добро пожаловать в админ-бота!",
      MAIN_MENU
    );
  });

  bot.hears(["/menu", "Меню"], async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) {
      ctx.reply("⛔️ Доступ только для администраторов.");
      return;
    }
    ctx.reply(
      "Выберите действие:",
      MAIN_MENU
    );
  });

  bot.hears("Управление админами", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    ctx.reply(
      "🔧 Управление администраторами",
      ADMIN_MENU
    );
  });

  bot.hears("Назад в главное меню", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    ctx.reply(
      "Выберите действие:",
      MAIN_MENU
    );
  });

  bot.hears("Управление доступом", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    ctx.reply(
      "🔐 Управление доступом к документам",
      ACCESS_MENU
    );
  });

  bot.hears("Предоставить доступ", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      const res = await pool.query(`
        SELECT d.id, d.original_name, d.filename, d.type, c.name AS category
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        ORDER BY d.uploaded_at DESC
        LIMIT 20
      `);
      
      if (res.rows.length === 0) {
        await ctx.reply("Документов для предоставления доступа нет.");
        return;
      }
      
      const list = res.rows.map((doc: any, i: number) =>
        `#${i+1}  ${doc.original_name || doc.filename}\nКатегория: ${doc.category || "—"}\nТип: ${doc.type}`
      ).join("\n\n");
      
      await ctx.reply(
        "Выберите номер документа для предоставления доступа:\n\n" + list
      );
      accessStates.set(ctx.from!.id, { step: "selecting_document", documents: res.rows });
    } catch (e) {
      console.error("Ошибка при получении списка документов:", e);
      await ctx.reply("Ошибка при получении списка документов.");
    }
  });

  bot.hears("Отозвать доступ", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      const res = await pool.query(`
        SELECT d.id, d.original_name, d.filename, d.type, c.name AS category
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        -- 🔓 ДОСТУП ОТКРЫТ ДЛЯ ВСЕХ - ЗАКОММЕНТИРОВАНО
        -- WHERE EXISTS (SELECT 1 FROM document_access WHERE document_id = d.id AND is_active = TRUE)
        ORDER BY d.uploaded_at DESC
        LIMIT 20
      `);
      
      if (res.rows.length === 0) {
        await ctx.reply("Нет документов с предоставленным доступом.");
        return;
      }
      
      const list = res.rows.map((doc: any, i: number) =>
        `#${i+1}  ${doc.original_name || doc.filename}\nКатегория: ${doc.category || "—"}\nТип: ${doc.type}`
      ).join("\n\n");
      
      await ctx.reply(
        "Выберите номер документа для отзыва доступа:\n\n" + list
      );
      accessStates.set(ctx.from!.id, { step: "selecting_document_for_revoke", documents: res.rows });
    } catch (e) {
      console.error("Ошибка при получении списка документов:", e);
      await ctx.reply("Ошибка при получении списка документов.");
    }
  });

  bot.hears("Список доступа", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      const res = await pool.query(`
        SELECT d.id, d.original_name, d.filename, d.type, c.name AS category
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        -- 🔓 ДОСТУП ОТКРЫТ ДЛЯ ВСЕХ - ЗАКОММЕНТИРОВАНО
        -- WHERE EXISTS (SELECT 1 FROM document_access WHERE document_id = d.id AND is_active = TRUE)
        ORDER BY d.uploaded_at DESC
        LIMIT 20
      `);
      
      if (res.rows.length === 0) {
        await ctx.reply("Нет документов с предоставленным доступом.");
        return;
      }
      
      const list = res.rows.map((doc: any, i: number) =>
        `#${i+1}  ${doc.original_name || doc.filename}\nКатегория: ${doc.category || "—"}\nТип: ${doc.type}`
      ).join("\n\n");
      
      await ctx.reply(
        "Выберите номер документа для просмотра списка доступа:\n\n" + list
      );
      accessStates.set(ctx.from!.id, { step: "selecting_document_for_list", documents: res.rows });
    } catch (e) {
      console.error("Ошибка при получении списка документов:", e);
      await ctx.reply("Ошибка при получении списка документов.");
    }
  });

  bot.hears("Статистика доступа", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      const stats = await getAccessStatistics();
      if (stats.success) {
        const message = `📊 Статистика доступа к документам:\n\n` +
          `📄 Всего документов: ${stats.stats.totalDocuments}\n` +
          `🔑 Всего предоставленных доступов: ${stats.stats.totalAccessGrants}\n` +
          `👥 Уникальных пользователей с доступом: ${stats.stats.uniqueUsersWithAccess}\n` +
          `🆕 Доступов за последние 7 дней: ${stats.stats.recentAccessGrants}`;
        
        await ctx.reply(message, ACCESS_MENU);
      } else {
        await ctx.reply("Ошибка при получении статистики.", ACCESS_MENU);
      }
    } catch (e) {
      console.error("Ошибка при получении статистики:", e);
      await ctx.reply("Ошибка при получении статистики.", ACCESS_MENU);
    }
  });

  bot.hears("Обработать все документы", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      await ctx.reply("🔄 Начинаю обработку всех необработанных документов...");
      
      const result = await autoDocumentProcessor.processAllUnprocessedDocuments();
      
      if (result.success) {
        await ctx.reply(
          `✅ ${result.message}\n\n` +
          `📊 Результаты:\n` +
          `• Успешно обработано: ${result.processed}\n` +
          `• Ошибок: ${result.errors}`,
          ACCESS_MENU
        );
      } else {
        await ctx.reply(`❌ Ошибка массовой обработки: ${result.message}`, ACCESS_MENU);
      }
    } catch (error) {
      console.error("Ошибка массовой обработки:", error);
      const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
      await ctx.reply(`❌ Ошибка: ${errorMessage}`, ACCESS_MENU);
    }
  });

  bot.hears("Управление системой", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    ctx.reply(
      "⚙️ Управление системой",
      SYSTEM_MENU
    );
  });

  bot.hears("Управление очередью", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      const { requestQueue } = await import("../utils/requestQueue");
      const stats = requestQueue.getStats();
      
      const queueMessage = `📊 *Управление очередью запросов*

*Текущая статистика:*
• Всего запросов: ${stats.totalRequests}
• Активных запросов: ${stats.activeRequests}
• В очереди: ${stats.queuedRequests}
• Среднее время ожидания: ${stats.averageWaitTime}ms
• Максимальное время ожидания: ${stats.maxWaitTime}ms

*Статус системы:*
• Очередь: ${stats.queuedRequests > 0 ? '🟡 Загружена' : '🟢 Свободна'}
• Ollama: ${stats.activeRequests > 0 ? '🟡 Обрабатывает' : '🟢 Готова'}

*Рекомендации:*
${stats.queuedRequests > 10 ? '⚠️ Высокая нагрузка - рассмотрите увеличение ресурсов' : '✅ Нагрузка в норме'}`;

      const queueMenu = Markup.keyboard([
        ["📊 Обновить статистику", "🧹 Очистить очередь"],
        ["⚙️ Настройки очереди", "Назад в главное меню"]
      ]).resize();

      await ctx.reply(queueMessage, {
        parse_mode: 'Markdown',
        ...queueMenu
      });
      
    } catch (error) {
      console.error("Ошибка при получении статистики очереди:", error);
      await ctx.reply("❌ Ошибка при получении статистики очереди");
    }
  });

  bot.hears("Статус системы", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      const status = await restartManager.checkProjectStatus();
      
      let message = `📊 Статус системы:\n\n`;
      message += `🔄 Состояние: ${status.isRunning ? 'Запущена' : 'Остановлена'}\n`;
      message += `📝 ${status.message}\n\n`;
      
      if (status.processes.length > 0) {
        message += `📋 Активные процессы:\n`;
        status.processes.forEach((proc, index) => {
          message += `${index + 1}. PID: ${proc.pid}\n   Команда: ${proc.command}\n`;
        });
      }
      
      await ctx.reply(message, SYSTEM_MENU);
    } catch (error) {
      console.error("Ошибка проверки статуса:", error);
      const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
      await ctx.reply(`❌ Ошибка проверки статуса: ${errorMessage}`, SYSTEM_MENU);
    }
  });

  bot.hears("Полная перезагрузка", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      await ctx.reply(
        "⚠️ Внимание! Выполняется полная перезагрузка проекта с очисткой.\n\n" +
        "Это может занять несколько минут. Проект будет временно недоступен.\n\n" +
        "🔐 Введите ключ подтверждения 0000 для продолжения:",
        RESTART_CONFIRMATION_MENU
      );
      
      restartStates.set(ctx.from!.id, { waitingForKey: true, restartType: 'full' });
      
    } catch (error) {
      console.error("Ошибка перезагрузки:", error);
      const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
      await ctx.reply(`❌ Ошибка: ${errorMessage}`, SYSTEM_MENU);
    }
  });

  bot.hears("Безопасная перезагрузка", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      await ctx.reply(
        "🔄 Выполняется безопасная перезагрузка проекта.\n\n" +
        "Админ бот останется активным. Проект будет перезапущен в фоне.\n\n" +
        "🔐 Введите ключ подтверждения 0000 для продолжения:",
        RESTART_CONFIRMATION_MENU
      );
      
      restartStates.set(ctx.from!.id, { waitingForKey: true, restartType: 'safe' });
      
    } catch (error) {
      console.error("Ошибка безопасной перезагрузки:", error);
      const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
      await ctx.reply(`❌ Ошибка: ${errorMessage}`, SYSTEM_MENU);
    }
  });

  bot.hears("Принудительная остановка", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      await ctx.reply("⚠️ Внимание! Выполняется принудительная остановка всех процессов проекта.\n\nПроект будет полностью остановлен.");
      
      const result = await restartManager.forceStop();
      
      if (result.success) {
        await ctx.reply(
          `✅ ${result.message}\n\n` +
          `🛑 Остановлено процессов: ${result.stoppedProcesses}\n\n` +
          `⚠️ Для возобновления работы используйте команду "Полная перезагрузка".`,
          SYSTEM_MENU
        );
      } else {
        await ctx.reply(`❌ Ошибка остановки: ${result.message}`, SYSTEM_MENU);
      }
    } catch (error) {
      console.error("Ошибка остановки:", error);
      const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
      await ctx.reply(`❌ Ошибка: ${errorMessage}`, SYSTEM_MENU);
    }
  });

  bot.hears("Доступ ко всем документам", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    accessStates.set(ctx.from!.id, { step: "granting_all_access" });
    await ctx.reply(
      "🔓 Предоставление доступа ко всем документам\n\n" +
      "Введите username пользователя (например: @username или username):\n\n" +
      "⚠️ Внимание: Это действие предоставит доступ ко ВСЕМ документам в системе!",
      Markup.keyboard([["Отмена"]]).oneTime().resize()
    );
  });

  bot.hears("Отозвать весь доступ", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    accessStates.set(ctx.from!.id, { step: "revoking_all_access" });
    await ctx.reply(
      "🔒 Отзыв доступа ко всем документам\n\n" +
      "Введите username пользователя (например: @username или username):\n\n" +
      "⚠️ Внимание: Это действие отзовет доступ ко ВСЕМ документам!",
      Markup.keyboard([["Отмена"]]).oneTime().resize()
    );
  });

  bot.hears("Пользователи с доступом", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      const usersResult = await getAllUsersWithAccess();
      if (usersResult.success) {
        if (usersResult.users.length === 0) {
          await ctx.reply("👥 Пользователи с доступом к документам:\n\n" +
            "Список пуст. Никто не имеет доступа к документам.", ACCESS_MENU);
          return;
        }

        const userList = usersResult.users.map((user, i) => 
          `#${i+1} @${user.username}\n` +
          `   📄 Доступ к документам: ${user.document_count}\n` +
          `   📅 Последний доступ: ${new Date(user.last_granted).toLocaleString()}`
        ).join("\n\n");

        await ctx.reply(
          `👥 Пользователи с доступом к документам:\n\n${userList}`,
          ACCESS_MENU
        );
      } else {
        await ctx.reply("Ошибка при получении списка пользователей.", ACCESS_MENU);
      }
    } catch (e) {
      console.error("Ошибка при получении списка пользователей:", e);
      await ctx.reply("Ошибка при получении списка пользователей.", ACCESS_MENU);
    }
  });

  bot.hears("Пользователи без доступа", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    try {
      const usersResult = await getAllUsersWithoutAccess();
      if (usersResult.success) {
        if (usersResult.users.length === 0) {
          await ctx.reply("👥 Пользователи без доступа к документам:\n\n" +
            "Список пуст. Все пользователи имеют доступ или не было поисков.", ACCESS_MENU);
          return;
        }

        const userList = usersResult.users.map((user, i) => 
          `#${i+1} @${user.username}\n` +
          `   🔍 Поисков: ${user.search_count}\n` +
          `   📅 Последний поиск: ${new Date(user.last_search).toLocaleString()}`
        ).join("\n\n");

        await ctx.reply(
          `👥 Пользователи без доступа к документам:\n\n${userList}`,
          ACCESS_MENU
        );
      } else {
        await ctx.reply("Ошибка при получении списка пользователей.", ACCESS_MENU);
      }
    } catch (e) {
      console.error("Ошибка при получении списка пользователей:", e);
      await ctx.reply("Ошибка при получении списка пользователей.", ACCESS_MENU);
    }
  });

  bot.hears("Добавить админа", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    adminStates.set(ctx.from!.id, { step: "adding_admin" });
    await ctx.reply(
      "Введите username нового админа (например: @username или username):",
      Markup.keyboard([["Отмена"]]).oneTime().resize()
    );
  });

  bot.hears("Удалить админа", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    const adminsResult = await listAdmins();
    if (!adminsResult.success || adminsResult.admins.length === 0) {
      await ctx.reply("Список админов пуст или произошла ошибка при получении списка.");
      return;
    }

    const adminList = adminsResult.admins.map((admin, i) => 
      `#${i+1} @${admin.username} (ID: ${admin.user_id || 'не заходил'})`
    ).join("\n");
    
    adminStates.set(ctx.from!.id, { step: "removing_admin" });
    await ctx.reply(
      `Текущие админы:\n${adminList}\n\nВведите username админа для удаления:`,
      Markup.keyboard([["Отмена"]]).oneTime().resize()
    );
  });

  bot.hears("Список админов", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    const adminsResult = await listAdmins();
    if (!adminsResult.success) {
      await ctx.reply("Ошибка при получении списка админов.");
      return;
    }

    if (adminsResult.admins.length === 0) {
      await ctx.reply("Список админов пуст.");
      return;
    }

    const adminList = adminsResult.admins.map((admin, i) => 
      `#${i+1} @${admin.username}\n` +
      `   ID: ${admin.user_id || 'не заходил в бота'}\n` +
      `   Добавлен: ${new Date(admin.created_at).toLocaleString()}`
    ).join("\n\n");

    await ctx.reply(
      `📋 Список администраторов:\n\n${adminList}`,
      ADMIN_MENU
    );
  });

  bot.hears("Отмена", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    
    adminStates.delete(ctx.from!.id);
    await ctx.reply(
      "Действие отменено.",
      ADMIN_MENU
    );
  });

  type PaginationState = {
    type: 'documents' | 'search';
    page: number;
    query?: string;
    total: number;
  };
  const paginationStates = new Map<number, PaginationState>();

  bot.hears("Список документов", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    const page = 0;
    const res = await pool.query(`SELECT COUNT(*) FROM documents`);
    const total = parseInt(res.rows[0].count, 10);
    await showDocumentsPage(ctx, page, total);
    paginationStates.set(ctx.from!.id, { type: 'documents', page, total });
  });

  async function showDocumentsPage(ctx: Context, page: number, total: number) {
    const offset = page * PAGE_SIZE;
    const res = await pool.query(`
      SELECT d.id, d.original_name, d.type, d.uploaded_at, d.uploader_id, c.name AS category
      FROM documents d
      LEFT JOIN categories c ON d.category_id = c.id
      ORDER BY d.uploaded_at DESC
      LIMIT $1 OFFSET $2
    `, [PAGE_SIZE, offset]);
    if (res.rows.length === 0) {
      await ctx.reply("Документов пока нет.");
      return;
    }
    const list = res.rows.map((doc: { id: number; original_name?: string; filename?: string; type: string; uploaded_at?: string | Date; uploader_id?: number; category?: string; }, i: number) =>
      `#${offset + i + 1}  ${doc.original_name || doc.filename}\n` +
      `Категория: ${doc.category || "—"}\n` +
      `Тип: ${doc.type}\n` +
      `Загружен: ${doc.uploaded_at ? new Date(doc.uploaded_at).toLocaleString() : ""}\n` +
      `Uploader ID: ${doc.uploader_id}`
    ).join("\n\n");
    const buttons = [];
    if (page > 0) buttons.push("⬅️ Назад");
    if ((offset + PAGE_SIZE) < total) buttons.push("➡️ Далее");
    await ctx.reply(list, buttons.length ? Markup.keyboard([buttons, ["Меню"]]).oneTime().resize() : Markup.keyboard([["Меню"]]).oneTime().resize());
  }

  bot.hears("Поиск документов", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    await ctx.reply("Введите поисковый запрос (название, категория или uploader_id):");
    searchStates.set(ctx.from!.id, { step: "awaiting_query" });
  });

  const uploadStates = new Map<number, { step: string; filename?: string; filePath?: string }>();

  bot.hears("Загрузить документ", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    uploadStates.set(ctx.from!.id, { step: "awaiting_file" });
    await ctx.reply("Пожалуйста, отправьте PDF или Markdown файл.");
  });

  bot.on("document", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    if (!ctx.message || !('document' in ctx.message)) return;
    const state = uploadStates.get(ctx.from!.id);
    if (!state || state.step !== "awaiting_file") return;

    const file = ctx.message.document;
    const ext = path.extname(file.file_name || "").toLowerCase();
    
    const supportedFormats = ['.pdf', '.md', '.txt', '.xlsx', '.xls', '.docx', '.doc', '.pptx', '.ppt', '.jpg', '.jpeg', '.png', '.bmp', '.tiff', '.tif', '.webp'];
    
    if (!supportedFormats.includes(ext)) {
      await ctx.reply(`⛔️ Поддерживаются только следующие форматы:\n\n` +
        `📄 Документы: PDF, Markdown (.md), TXT\n` +
        `📊 Таблицы: Excel (.xlsx, .xls)\n` +
        `📝 Тексты: Word (.docx, .doc)\n` +
        `📊 Презентации: PowerPoint (.pptx, .ppt)\n` +
        `🖼️ Изображения: JPG, PNG, BMP, TIFF, WebP\n\n` +
        `Ваш файл: ${file.file_name} (${ext})`);
      return;
    }

    const fileLink = await ctx.telegram.getFileLink(file.file_id);
    const rawDir = path.join(__dirname, "../data/raw");
    if (!fs.existsSync(rawDir)) fs.mkdirSync(rawDir, { recursive: true });
    const filePath = path.join(rawDir, file.file_name || `file_${Date.now()}${ext}`);
    const res = await fetch(fileLink.href);
    const buffer = await res.arrayBuffer();
    fs.writeFileSync(filePath, Buffer.from(buffer));

    uploadStates.set(ctx.from!.id, { step: "awaiting_category", filename: file.file_name, filePath });

    const catRes = await pool.query("SELECT id, name FROM categories WHERE parent_id IS NULL ORDER BY name");
    const categories = catRes.rows;
    const buttons = categories.map((c: any) => [c.name]);
    buttons.push(["+ Создать новую категорию"]);
    await ctx.reply(
      `✅ Файл "${file.file_name}" загружен!\n\nВыберите категорию для документа или создайте новую:`,
      Markup.keyboard(buttons).oneTime().resize()
    );
  });

  bot.on("photo", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    if (!ctx.message || !('photo' in ctx.message)) return;
    const state = uploadStates.get(ctx.from!.id);
    if (!state || state.step !== "awaiting_file") return;

    const photos = ctx.message.photo;
    if (!photos || photos.length === 0) {
      await ctx.reply("❌ Изображение не найдено.");
      return;
    }

    const photo = photos[photos.length - 1];
    const fileId = photo.file_id;
    const fileSize = photo.file_size || 0;

    console.log(`🖼️ Получено изображение (${(fileSize / 1024 / 1024).toFixed(2)} MB)`);

    if (fileSize > 20 * 1024 * 1024) {
      await ctx.reply("❌ Изображение слишком большое. Максимальный размер: 20MB");
      return;
    }

    try {
      const fileLink = await ctx.telegram.getFileLink(fileId);
      const rawDir = path.join(__dirname, "../data/raw");
      if (!fs.existsSync(rawDir)) fs.mkdirSync(rawDir, { recursive: true });
      
      const fileName = `image_${Date.now()}.jpg`; // Telegram обычно возвращает JPG
      const filePath = path.join(rawDir, fileName);
      
      const res = await fetch(fileLink.href);
      const buffer = await res.arrayBuffer();
      fs.writeFileSync(filePath, Buffer.from(buffer));

      console.log(`💾 Изображение сохранено: ${filePath}`);

      uploadStates.set(ctx.from!.id, { step: "awaiting_category", filename: fileName, filePath });

      const catRes = await pool.query("SELECT id, name FROM categories WHERE parent_id IS NULL ORDER BY name");
      const categories = catRes.rows;
      const buttons = categories.map((c: any) => [c.name]);
      buttons.push(["+ Создать новую категорию"]);
      
      await ctx.reply(
        `✅ Изображение загружено!\n\n🖼️ Файл будет обработан с помощью OCR для извлечения текста.\n\nВыберите категорию для изображения или создайте новую:`,
        Markup.keyboard(buttons).oneTime().resize()
      );

    } catch (error) {
      console.error("❌ Ошибка при обработке изображения:", error);
      await ctx.reply(`❌ Ошибка при обработке изображения: ${error}`);
    }
  });

  type DeleteState = { step: string; docs?: any[] };
  const deleteStates = new Map<number, DeleteState>();

  bot.hears("Удалить документ", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) {
      console.log("Не админ:", ctx.from?.id);
      return;
    }
    console.log("Команда 'Удалить документ' получена от", ctx.from?.id);
    await ctx.reply("Обработка удаления документа...");
    deleteStates.set(ctx.from!.id, { step: "awaiting_doc_number" });
    try {
      const res = await pool.query(`
        SELECT d.id, d.original_name, d.filename, d.type, d.uploaded_at, c.name AS category
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        ORDER BY d.uploaded_at DESC
        LIMIT 20
      `);
      if (res.rows.length === 0) {
        await ctx.reply("Документов для удаления нет.");
        deleteStates.delete(ctx.from!.id);
        return;
      }
      const list = res.rows.map((doc: { id: number; original_name?: string; filename?: string; type: string; uploaded_at?: string | Date; uploader_id?: number; category?: string; }, i: number) =>
        `#${i+1}  ${doc.original_name || doc.filename}\nКатегория: ${doc.category || "—"}\nТип: ${doc.type}`
      ).join("\n\n");
      await ctx.reply(
        "Выберите номер документа для удаления (отправьте число):\n\n" + list
      );
      deleteStates.set(ctx.from!.id, { step: "awaiting_doc_number", docs: res.rows });
    } catch (e) {
      console.error("Ошибка при получении списка документов для удаления:", e);
      await ctx.reply("Ошибка при получении списка документов.");
      deleteStates.delete(ctx.from!.id);
    }
  });

  type CategoryState = { step: string; categories?: any[]; selectedId?: number };
  const categoryStates = new Map<number, CategoryState>();

  bot.hears("Категории", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    try {
      const res = await pool.query("SELECT id, name FROM categories ORDER BY name");
      if (res.rows.length === 0) {
        await ctx.reply("Категорий пока нет. Хотите создать новую?", Markup.keyboard([["+ Создать категорию"], ["Меню"]]).oneTime().resize());
        categoryStates.set(ctx.from!.id, { step: "awaiting_create" });
        return;
      }
      const list = res.rows.map((cat: { id: number; name: string; }, i: number) => `#${i+1}  ${cat.name}`).join("\n");
      await ctx.reply(
        "Список категорий:\n" + list,
        Markup.keyboard([
          ["+ Создать категорию", "- Удалить категорию", "✏️ Переименовать категорию"],
          ["Меню"]
        ]).oneTime().resize()
      );
      categoryStates.set(ctx.from!.id, { step: "main", categories: res.rows });
    } catch (e) {
      console.error("Ошибка при получении категорий:", e);
      await ctx.reply("Ошибка при получении категорий.");
    }
  });

  type MoveState = { step: string; docs?: any[]; categories?: any[]; selectedDocId?: number };
  const moveStates = new Map<number, MoveState>();

  bot.hears("Переместить документ", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    try {
      const res = await pool.query(`
        SELECT d.id, d.original_name, d.filename, d.type, c.name AS category
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        ORDER BY d.uploaded_at DESC
        LIMIT 20
      `);
      if (res.rows.length === 0) {
        await ctx.reply("Документов для перемещения нет.");
        return;
      }
      const list = res.rows.map((doc: { id: number; original_name?: string; filename?: string; type: string; uploaded_at?: string | Date; uploader_id?: number; category?: string; }, i: number) =>
        `#${i+1}  ${doc.original_name || doc.filename}\nКатегория: ${doc.category || "—"}\nТип: ${doc.type}`
      ).join("\n\n");
      await ctx.reply(
        "Выберите номер документа для перемещения (отправьте число):\n\n" + list
      );
      moveStates.set(ctx.from!.id, { step: "awaiting_doc_number", docs: res.rows });
    } catch (e) {
      console.error("Ошибка при получении списка документов для перемещения:", e);
      await ctx.reply("Ошибка при получении списка документов.");
    }
  });

  type SearchState = { step: string };
  const searchStates = new Map<number, SearchState>();

  bot.on("text", async (ctx: Context) => {
    if (!(await isAdminFromDB(ctx))) return;
    if (!ctx.message || !("text" in ctx.message)) return;
    const text = ctx.message.text.trim();

    const pagState = paginationStates.get(ctx.from!.id);
    if (pagState) {
      if (text === "➡️ Далее") {
        const nextPage = pagState.page + 1;
        if (pagState.type === 'documents') {
          await showDocumentsPage(ctx, nextPage, pagState.total);
          paginationStates.set(ctx.from!.id, { ...pagState, page: nextPage });
          return;
        }
        if (pagState.type === 'search' && pagState.query) {
          await showSearchPage(ctx, pagState.query, nextPage, pagState.total);
          paginationStates.set(ctx.from!.id, { ...pagState, page: nextPage });
          return;
        }
      }
      if (text === "⬅️ Назад" && pagState.page > 0) {
        const prevPage = pagState.page - 1;
        if (pagState.type === 'documents') {
          await showDocumentsPage(ctx, prevPage, pagState.total);
          paginationStates.set(ctx.from!.id, { ...pagState, page: prevPage });
          return;
        }
        if (pagState.type === 'search' && pagState.query) {
          await showSearchPage(ctx, pagState.query, prevPage, pagState.total);
          paginationStates.set(ctx.from!.id, { ...pagState, page: prevPage });
          return;
        }
      }
    }

    const searchState = searchStates.get(ctx.from!.id);
    if (searchState && searchState.step === "awaiting_query") {
      const query = text;
      if (!query) {
        await ctx.reply("Пустой запрос. Введите поисковый запрос:");
        return;
      }
      const countRes = await pool.query(`
        SELECT COUNT(*) FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        WHERE d.original_name ILIKE $1 OR d.filename ILIKE $1 OR c.name ILIKE $1 OR CAST(d.uploader_id AS TEXT) ILIKE $1
      `, [`%${query}%`]);
      const total = parseInt(countRes.rows[0].count, 10);
      await showSearchPage(ctx, query, 0, total);
      paginationStates.set(ctx.from!.id, { type: 'search', page: 0, query, total });
      searchStates.delete(ctx.from!.id);
      return;
    }

    const delState = deleteStates.get(ctx.from!.id);
    if (delState && delState.step === "awaiting_doc_number" && delState.docs) {
      const num = parseInt(text, 10);
      const docs = delState.docs;
      if (!num || num < 1 || num > docs.length) {
        await ctx.reply("Некорректный номер. Пожалуйста, отправьте число из списка.");
        return;
      }
      const doc = docs[num - 1];
      await ctx.reply(`Вы уверены, что хотите удалить документ '${doc.original_name || doc.filename}'?`, Markup.keyboard([["Да"], ["Нет"]]).oneTime().resize());
      confirmStates.set(ctx.from!.id, { type: 'document', id: doc.id, name: doc.original_name || doc.filename });
      deleteStates.delete(ctx.from!.id);
      return;
    }

    const state = uploadStates.get(ctx.from!.id);
    if (state) {
      if (state.step === "awaiting_category") {
        const catName = text;
        if (catName === "+ Создать новую категорию") {
          uploadStates.set(ctx.from!.id, { ...state, step: "awaiting_new_category" });
          await ctx.reply("Введите название новой категории:");
          return;
        }
        const catRes = await pool.query("SELECT id FROM categories WHERE name = $1 AND parent_id IS NULL", [catName]);
        let categoryId;
        if (catRes.rows.length > 0) {
          categoryId = catRes.rows[0].id;
        } else {
          await ctx.reply("⛔️ Такой категории нет. Выберите из списка или создайте новую.");
          return;
        }
        const ext = state.filename?.split('.').pop()?.toLowerCase() || "unknown";
        const type = ext === "pdf" ? "pdf" : ext === "md" ? "md" : "unknown";
        const insertResult = await pool.query(
          "INSERT INTO documents (filename, category_id, type, uploader_id, original_name) VALUES ($1, $2, $3, $4, $5) RETURNING id",
          [state.filePath, categoryId, type, ctx.from?.id, state.filename]
        );
        const documentId = insertResult.rows[0].id;
        
        uploadStates.delete(ctx.from!.id);
        await ctx.reply(`✅ Документ '${state.filename}' загружен в категорию '${catName}'.\nТип: ${type}\nКатегория: ${catName}\n\n🔄 Начинаю автоматическую обработку...`,
          Markup.removeKeyboard());
        
        await logAdminAction(ctx, "upload_document", "document", null, state.filename ?? null, `category: ${catName}`);
        
        try {
          const processResult = await autoDocumentProcessor.processNewDocument(documentId);
          if (processResult.success) {
            await ctx.reply(`✅ Обработка завершена!\n\n${processResult.message}`);
          } else {
            await ctx.reply(`⚠️ Документ загружен, но обработка не удалась:\n\n${processResult.message}`);
          }
        } catch (error) {
          console.error("Ошибка автоматической обработки:", error);
          const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
          await ctx.reply(`⚠️ Документ загружен, но произошла ошибка при обработке:\n\n${errorMessage}`);
        }
        
        return;
      }
      if (state.step === "awaiting_new_category") {
        const newCat = text;
        if (!newCat) {
          await ctx.reply("⛔️ Название не может быть пустым. Введите ещё раз:");
          return;
        }
        const ins = await pool.query("INSERT INTO categories (name) VALUES ($1) RETURNING id", [newCat]);
        const categoryId = ins.rows[0].id;
        const ext2 = state.filename?.split('.').pop()?.toLowerCase() || "unknown";
        const type2 = ext2 === "pdf" ? "pdf" : ext2 === "md" ? "md" : "unknown";
        const insertResult2 = await pool.query(
          "INSERT INTO documents (filename, category_id, type, uploader_id, original_name) VALUES ($1, $2, $3, $4, $5) RETURNING id",
          [state.filePath, categoryId, type2, ctx.from?.id, state.filename]
        );
        const documentId2 = insertResult2.rows[0].id;
        
        uploadStates.delete(ctx.from!.id);
        await ctx.reply(`✅ Категория '${newCat}' создана и документ '${state.filename}' загружен.\nТип: ${type2}\nКатегория: ${newCat}\n\n🔄 Начинаю автоматическую обработку...`,
          Markup.removeKeyboard());
        
        try {
          const processResult = await autoDocumentProcessor.processNewDocument(documentId2);
          if (processResult.success) {
            await ctx.reply(`✅ Обработка завершена!\n\n${processResult.message}`);
          } else {
            await ctx.reply(`⚠️ Документ загружен, но обработка не удалась:\n\n${processResult.message}`);
          }
        } catch (error) {
          console.error("Ошибка автоматической обработки:", error);
          const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
          await ctx.reply(`⚠️ Документ загружен, но произошла ошибка при обработке:\n\n${errorMessage}`);
        }
        
        return;
      }
    }

    const moveState = moveStates.get(ctx.from!.id);
    if (moveState) {
      if (moveState.step === "awaiting_doc_number" && moveState.docs) {
        const num = parseInt(text, 10);
        const docs = moveState.docs;
        if (!num || num < 1 || num > docs.length) {
          await ctx.reply("Некорректный номер. Пожалуйста, отправьте число из списка.");
          return;
        }
        const doc = docs[num - 1];
        const catRes = await pool.query("SELECT id, name FROM categories ORDER BY name");
        if (catRes.rows.length === 0) {
          await ctx.reply("Нет категорий для перемещения.");
          moveStates.delete(ctx.from!.id);
          return;
        }
        const list = catRes.rows.map((cat: { id: number; name: string; }, i: number) => `#${i+1}  ${cat.name}`).join("\n");
        await ctx.reply("Выберите номер новой категории для документа:\n" + list);
        moveStates.set(ctx.from!.id, { step: "awaiting_cat_number", docs, categories: catRes.rows, selectedDocId: doc.id });
        return;
      }
      if (moveState.step === "awaiting_cat_number" && moveState.categories && moveState.selectedDocId) {
        const num = parseInt(text, 10);
        const cats = moveState.categories;
        if (!num || num < 1 || num > cats.length) {
          await ctx.reply("Некорректный номер. Пожалуйста, отправьте число из списка.");
          return;
        }
        const cat = cats[num - 1];
        const doc = moveState.docs?.find((d: any) => d.id === moveState.selectedDocId);
        await pool.query("UPDATE documents SET category_id = $1 WHERE id = $2", [cat.id, moveState.selectedDocId]);
        await ctx.reply(`✅ Документ перемещён в категорию '${cat.name}'!`);
        await logAdminAction(ctx, "move_document", "document", moveState.selectedDocId, doc ? (doc.original_name || doc.filename) : null, `to_category: ${cat.name}`);
        moveStates.delete(ctx.from!.id);
        return;
      }
    }

    const catState = categoryStates.get(ctx.from!.id);
    if (catState) {
      const text = ctx.message.text.trim();
      console.log("catState:", catState, "text:", text);
      if ((catState.step === "main" || catState.step === "awaiting_create") && text.includes("Создать категорию")) {
        console.log("Переход к созданию категории, text:", text);
        await ctx.reply("Введите название новой категории:");
        categoryStates.set(ctx.from!.id, { step: "creating" });
        return;
      }
      if (catState.step === "creating") {
        if (!text) {
          await ctx.reply("⛔️ Название не может быть пустым. Введите ещё раз:");
          return;
        }
        try {
          await pool.query("INSERT INTO categories (name) VALUES ($1)", [text]);
          await ctx.reply(`✅ Категория '${text}' создана!`, Markup.keyboard([["Меню"]]).oneTime().resize());
          await logAdminAction(ctx, "create_category", "category", null, text);
        } catch (e) {
          await ctx.reply("Ошибка при создании категории. Возможно, такая уже есть.");
        }
        categoryStates.delete(ctx.from!.id);
        return;
      }
      if (catState.step === "main" && text.startsWith("-")) {
        const cats = catState.categories || [];
        if (cats.length === 0) {
          await ctx.reply("Нет категорий для удаления.");
          categoryStates.delete(ctx.from!.id);
          return;
        }
        const list = cats.map((cat: { id: number; name: string; }, i: number) => `#${i+1}  ${cat.name}`).join("\n");
        await ctx.reply("Введите номер категории для удаления:\n" + list);
        categoryStates.set(ctx.from!.id, { step: "deleting", categories: cats });
        return;
      }
      if (catState.step === "deleting") {
        const cats = catState.categories || [];
        const num = parseInt(text, 10);
        if (!num || num < 1 || num > cats.length) {
          await ctx.reply("Некорректный номер. Пожалуйста, отправьте число из списка.");
          return;
        }
        const cat = cats[num - 1];
        const docs = await pool.query("SELECT 1 FROM documents WHERE category_id = $1 LIMIT 1", [cat.id]);
        if (docs.rows.length > 0) {
          await ctx.reply("⛔️ В категории есть документы. Сначала удалите или переместите их.");
          categoryStates.delete(ctx.from!.id);
          return;
        }
        await ctx.reply(`Вы уверены, что хотите удалить категорию '${cat.name}'?`, Markup.keyboard([["Да"], ["Нет"]]).oneTime().resize());
        confirmStates.set(ctx.from!.id, { type: 'category', id: cat.id, name: cat.name });
        categoryStates.delete(ctx.from!.id);
        return;
      }
      if (catState.step === "main" && text.startsWith("✏️")) {
        const cats = catState.categories || [];
        if (cats.length === 0) {
          await ctx.reply("Нет категорий для переименования.");
          categoryStates.delete(ctx.from!.id);
          return;
        }
        const list = cats.map((cat: { id: number; name: string; }, i: number) => `#${i+1}  ${cat.name}`).join("\n");
        await ctx.reply("Введите номер категории для переименования:\n" + list);
        categoryStates.set(ctx.from!.id, { step: "renaming", categories: cats });
        return;
      }
      if (catState.step === "renaming") {
        const cats = catState.categories || [];
        const num = parseInt(text, 10);
        if (!num || num < 1 || num > cats.length) {
          await ctx.reply("Некорректный номер. Пожалуйста, отправьте число из списка.");
          return;
        }
        categoryStates.set(ctx.from!.id, { step: "renaming_new_name", categories: cats, selectedId: cats[num - 1].id });
        await ctx.reply("Введите новое название для категории:");
        return;
      }
      if (catState.step === "renaming_new_name" && catState.selectedId) {
        if (!text) {
          await ctx.reply("⛔️ Название не может быть пустым. Введите ещё раз:");
          return;
        }
        await pool.query("UPDATE categories SET name = $1 WHERE id = $2", [text, catState.selectedId]);
        await ctx.reply(`✅ Категория переименована в '${text}'!`, Markup.keyboard([["Меню"]]).oneTime().resize());
        await logAdminAction(ctx, "rename_category", "category", catState.selectedId, text);
        categoryStates.delete(ctx.from!.id);
        return;
      }
      if (text === "Меню") {
        categoryStates.delete(ctx.from!.id);
        await ctx.reply("Главное меню:", Markup.keyboard([
          ["Загрузить документ"],
          ["Удалить документ"],
          ["Категории"],
          ["Список документов"]
        ]).resize());
        return;
      }
    }

    const adminState = adminStates.get(ctx.from!.id);
    if (adminState) {
      if (adminState.step === "adding_admin") {
        const username = text;
        if (username === "Отмена") {
          adminStates.delete(ctx.from!.id);
          await ctx.reply("Действие отменено.", ADMIN_MENU);
          return;
        }
        const result = await addAdminByUsername(username);
        if (result.success) {
          await ctx.reply(result.message, ADMIN_MENU);
          adminStates.delete(ctx.from!.id);
        } else {
          await ctx.reply(result.message, ADMIN_MENU);
        }
        return;
      }
      if (adminState.step === "removing_admin") {
        const username = text;
        if (username === "Отмена") {
          adminStates.delete(ctx.from!.id);
          await ctx.reply("Действие отменено.", ADMIN_MENU);
          return;
        }
        const result = await removeAdminByUsername(username);
        if (result.success) {
          await ctx.reply(result.message, ADMIN_MENU);
          adminStates.delete(ctx.from!.id);
        } else {
          await ctx.reply(result.message, ADMIN_MENU);
        }
        return;
      }
      if (text === "Назад в главное меню") {
        adminStates.delete(ctx.from!.id);
        await ctx.reply(
          "Выберите действие:",
          MAIN_MENU
        );
        return;
      }
    }

    if (text === "📊 Обновить статистику") {
      try {
        const { requestQueue } = await import("../utils/requestQueue");
        const stats = requestQueue.getStats();
        
        const queueMessage = `📊 *Статистика очереди запросов (обновлено)*

*Текущая статистика:*
• Всего запросов: ${stats.totalRequests}
• Активных запросов: ${stats.activeRequests}
• В очереди: ${stats.queuedRequests}
• Среднее время ожидания: ${stats.averageWaitTime}ms
• Максимальное время ожидания: ${stats.maxWaitTime}ms

*Статус системы:*
• Очередь: ${stats.queuedRequests > 0 ? '🟡 Загружена' : '🟢 Свободна'}
• Ollama: ${stats.activeRequests > 0 ? '🟡 Обрабатывает' : '🟢 Готова'}

*Рекомендации:*
${stats.queuedRequests > 10 ? '⚠️ Высокая нагрузка - рассмотрите увеличение ресурсов' : '✅ Нагрузка в норме'}`;

        const queueMenu = Markup.keyboard([
          ["📊 Обновить статистику", "🧹 Очистить очередь"],
          ["⚙️ Настройки очереди", "Назад в главное меню"]
        ]).resize();

        await ctx.reply(queueMessage, {
          parse_mode: 'Markdown',
          ...queueMenu
        });
        
      } catch (error) {
        console.error("Ошибка при обновлении статистики очереди:", error);
        await ctx.reply("❌ Ошибка при обновлении статистики очереди");
      }
      return;
    }

    if (text === "🧹 Очистить очередь") {
      try {
        const { requestQueue } = await import("../utils/requestQueue");
        requestQueue.clearQueue();
        
        await ctx.reply("🧹 Очередь запросов очищена администратором");
        
        const queueMenu = Markup.keyboard([
          ["📊 Обновить статистику", "🧹 Очистить очередь"],
          ["⚙️ Настройки очереди", "Назад в главное меню"]
        ]).resize();

        await ctx.reply("Выберите действие:", queueMenu);
        
      } catch (error) {
        console.error("Ошибка при очистке очереди:", error);
        await ctx.reply("❌ Ошибка при очистке очереди");
      }
      return;
    }

    if (text === "⚙️ Настройки очереди") {
      const settingsMessage = `⚙️ *Настройки очереди запросов*

*Текущие параметры:*
• Максимум одновременных запросов: 3
• Максимум запросов в очереди: 20
• Таймаут запроса: 2 минуты

*Рекомендации для презентации:*
• При высокой нагрузке увеличьте лимит одновременных запросов
• Настройте таймауты в зависимости от модели Ollama
• Мониторьте статистику каждые 5-10 минут

*Изменение параметров:*
Для изменения параметров отредактируйте файл \`src/utils/requestQueue.ts\`
и перезапустите бота.`;

      const settingsMenu = Markup.keyboard([
        ["📊 Обновить статистику", "🧹 Очистить очередь"],
        ["⚙️ Настройки очереди", "Назад в главное меню"]
      ]).resize();

      await ctx.reply(settingsMessage, {
        parse_mode: 'Markdown',
        ...settingsMenu
      });
      return;
    }

    const accessState = accessStates.get(ctx.from!.id);
    if (accessState) {
      if (accessState.step === "selecting_document" && accessState.documents) {
        const num = parseInt(text, 10);
        const docs = accessState.documents;
        if (!num || num < 1 || num > docs.length) {
          await ctx.reply("Некорректный номер. Пожалуйста, отправьте число из списка.");
          return;
        }
        const doc = docs[num - 1];
        await ctx.reply(
          `Введите username пользователя для предоставления доступа к документу '${doc.original_name || doc.filename}':\n\nПример: @username или username`,
          Markup.keyboard([["Отмена"]]).oneTime().resize()
        );
        accessStates.set(ctx.from!.id, { step: "awaiting_username", documents: docs, selectedDocId: doc.id });
        return;
      }

      if (accessState.step === "awaiting_username" && accessState.selectedDocId) {
        const username = text;
        if (username === "Отмена") {
          accessStates.delete(ctx.from!.id);
          await ctx.reply("Действие отменено.", ACCESS_MENU);
          return;
        }
        
        const result = await grantDocumentAccess(accessState.selectedDocId, username, ctx.from!.id);
        if (result.success) {
          await ctx.reply(result.message, ACCESS_MENU);
          await logAdminAction(ctx, "grant_access", "document", accessState.selectedDocId, null, `username: ${username}`);
        } else {
          await ctx.reply(result.message, ACCESS_MENU);
        }
        accessStates.delete(ctx.from!.id);
        return;
      }

      if (accessState.step === "selecting_document_for_revoke" && accessState.documents) {
        const num = parseInt(text, 10);
        const docs = accessState.documents;
        if (!num || num < 1 || num > docs.length) {
          await ctx.reply("Некорректный номер. Пожалуйста, отправьте число из списка.");
          return;
        }
        const doc = docs[num - 1];
        
        const accessList = await getDocumentAccessList(doc.id);
        if (!accessList.success || accessList.accessList.length === 0) {
          await ctx.reply("У этого документа нет пользователей с доступом.", ACCESS_MENU);
          accessStates.delete(ctx.from!.id);
          return;
        }
        
        const list = accessList.accessList.map((access: any, i: number) =>
          `#${i+1} @${access.username}\nПредоставлен: ${new Date(access.granted_at).toLocaleString()}\nАдмином: @${access.granted_by_username}`
        ).join("\n\n");
        
        await ctx.reply(
          `Выберите номер пользователя для отзыва доступа к документу '${doc.original_name || doc.filename}':\n\n${list}`,
          Markup.keyboard([["Отмена"]]).oneTime().resize()
        );
        accessStates.set(ctx.from!.id, { 
          step: "selecting_user_for_revoke", 
          documents: docs, 
          selectedDocId: doc.id, 
          accessList: accessList.accessList 
        });
        return;
      }

      if (accessState.step === "selecting_user_for_revoke" && accessState.accessList && accessState.selectedDocId) {
        const num = parseInt(text, 10);
        const accessList = accessState.accessList;
        if (!num || num < 1 || num > accessList.length) {
          await ctx.reply("Некорректный номер. Пожалуйста, отправьте число из списка.");
          return;
        }
        const access = accessList[num - 1];
        
        const result = await revokeDocumentAccess(accessState.selectedDocId, access.username);
        if (result.success) {
          await ctx.reply(result.message, ACCESS_MENU);
          await logAdminAction(ctx, "revoke_access", "document", accessState.selectedDocId, null, `username: ${access.username}`);
        } else {
          await ctx.reply(result.message, ACCESS_MENU);
        }
        accessStates.delete(ctx.from!.id);
        return;
      }

      if (accessState.step === "selecting_document_for_list" && accessState.documents) {
        const num = parseInt(text, 10);
        const docs = accessState.documents;
        if (!num || num < 1 || num > docs.length) {
          await ctx.reply("Некорректный номер. Пожалуйста, отправьте число из списка.");
          return;
        }
        const doc = docs[num - 1];
        
        const accessList = await getDocumentAccessList(doc.id);
        if (!accessList.success || accessList.accessList.length === 0) {
          await ctx.reply("У этого документа нет пользователей с доступом.", ACCESS_MENU);
          accessStates.delete(ctx.from!.id);
          return;
        }
        
        const list = accessList.accessList.map((access: any, i: number) =>
          `#${i+1} @${access.username}\nПредоставлен: ${new Date(access.granted_at).toLocaleString()}\nАдмином: @${access.granted_by_username}\nСтатус: ${access.is_active ? '✅ Активен' : '❌ Отозван'}`
        ).join("\n\n");
        
        await ctx.reply(
          `📋 Список пользователей с доступом к документу '${doc.original_name || doc.filename}':\n\n${list}`,
          ACCESS_MENU
        );
        accessStates.delete(ctx.from!.id);
        return;
      }

      if (accessState.step === "granting_all_access") {
        if (text === "Отмена") {
          accessStates.delete(ctx.from!.id);
          await ctx.reply("Действие отменено.", ACCESS_MENU);
          return;
        }
        
        const username = text;
        const result = await grantAccessToAllDocuments(username, ctx.from!.id);
        if (result.success) {
          await ctx.reply(
            `✅ ${result.message}\n\n` +
            `📊 Предоставлено доступов: ${result.grantedCount}`,
            ACCESS_MENU
          );
          await logAdminAction(ctx, "grant_all_access", "user", null, null, `username: ${username}, documents: ${result.grantedCount}`);
        } else {
          await ctx.reply(`❌ ${result.message}`, ACCESS_MENU);
        }
        accessStates.delete(ctx.from!.id);
        return;
      }

      if (accessState.step === "revoking_all_access") {
        if (text === "Отмена") {
          accessStates.delete(ctx.from!.id);
          await ctx.reply("Действие отменено.", ACCESS_MENU);
          return;
        }
        
        const username = text;
        const result = await revokeAccessFromAllDocuments(username);
        if (result.success) {
          await ctx.reply(
            `✅ ${result.message}\n\n` +
            `📊 Отозвано доступов: ${result.revokedCount}`,
            ACCESS_MENU
          );
          await logAdminAction(ctx, "revoke_all_access", "user", null, null, `username: ${username}, documents: ${result.revokedCount}`);
        } else {
          await ctx.reply(`❌ ${result.message}`, ACCESS_MENU);
        }
        accessStates.delete(ctx.from!.id);
        return;
      }

      if (text === "Отмена") {
        accessStates.delete(ctx.from!.id);
        await ctx.reply("Действие отменено.", ACCESS_MENU);
        return;
      }

      if (text === "Назад в главное меню") {
        accessStates.delete(ctx.from!.id);
        await ctx.reply(
          "Выберите действие:",
          MAIN_MENU
        );
        return;
      }
    }

    if (confirmStates.has(ctx.from!.id)) {
      if (text === "Да") {
        const conf = confirmStates.get(ctx.from!.id)!;
        if (conf.type === 'document') {
          const res = await pool.query("SELECT filename FROM documents WHERE id = $1", [conf.id]);
          await pool.query("DELETE FROM documents WHERE id = $1", [conf.id]);
          if (res.rows.length && fs.existsSync(res.rows[0].filename)) {
            fs.unlinkSync(res.rows[0].filename);
          }
          await ctx.reply(`Документ '${conf.name}' удалён.`, Markup.keyboard([["Меню"]]).oneTime().resize());
          await logAdminAction(ctx, "delete_document", "document", conf.id, conf.name);
        } else if (conf.type === 'category') {
          await pool.query("DELETE FROM categories WHERE id = $1", [conf.id]);
          await ctx.reply(`Категория '${conf.name}' удалена!`, Markup.keyboard([["Меню"]]).oneTime().resize());
          await logAdminAction(ctx, "delete_category", "category", conf.id, conf.name);
        }
        confirmStates.delete(ctx.from!.id);
        return;
      } else if (text === "Нет") {
        await ctx.reply("Удаление отменено.", Markup.keyboard([["Меню"]]).oneTime().resize());
        confirmStates.delete(ctx.from!.id);
        return;
      }
    }

    if (restartStates.has(ctx.from!.id)) {
      const restartState = restartStates.get(ctx.from!.id)!;
      if (restartState.waitingForKey) {
        if (text === "0000") {
          restartStates.delete(ctx.from!.id);
          
          try {
            if (restartState.restartType === 'safe') {
              await ctx.reply("🔐 Ключ подтвержден! Выполняю безопасную перезагрузку...");
              const result = await restartManager.safeRestart("0000");
              
              if (result.success) {
                await ctx.reply(
                  `✅ ${result.message}\n\n` +
                  `🆔 PID нового процесса: ${result.processId || 'Неизвестно'}\n\n` +
                  `ℹ️ Админ бот продолжает работать.`,
                  SYSTEM_MENU
                );
              } else {
                await ctx.reply(`❌ Ошибка перезагрузки: ${result.message}`, SYSTEM_MENU);
              }
            } else {
              await ctx.reply("🔐 Ключ подтвержден! Выполняю полную перезагрузку...");
              const result = await restartManager.fullRestart("0000");
              
              if (result.success) {
                await ctx.reply(
                  `✅ ${result.message}\n\n` +
                  `🆔 PID нового процесса: ${result.processId || 'Неизвестно'}\n\n` +
                  `⚠️ Рекомендуется проверить статус системы через несколько минут.`,
                  SYSTEM_MENU
                );
              } else {
                await ctx.reply(`❌ Ошибка перезагрузки: ${result.message}`, SYSTEM_MENU);
              }
            }
          } catch (error) {
            console.error("Ошибка перезагрузки:", error);
            const errorMessage = error instanceof Error ? error.message : 'Неизвестная ошибка';
            await ctx.reply(`❌ Ошибка: ${errorMessage}`, SYSTEM_MENU);
          }
          return;
        } else if (text === "Отмена") {
          restartStates.delete(ctx.from!.id);
          await ctx.reply("❌ Перезагрузка отменена.", SYSTEM_MENU);
          return;
        } else {
          await ctx.reply("❌ Неверный ключ подтверждения. Введите 0000 или нажмите 'Отмена'.");
          return;
        }
      }
    }

    bot.on("text", async (ctx) => {
      if (!(await isAdminFromDB(ctx))) return;
      if (ctx.message && "text" in ctx.message) {
        console.log("Текстовое сообщение:", ctx.message.text);
      }
    });
  });

  bot.launch();
  console.log("Админ-бот запущен");
}

async function showSearchPage(ctx: Context, query: string, page: number, total: number) {
  const offset = page * PAGE_SIZE;
  const res = await pool.query(`
    SELECT d.id, d.original_name, d.filename, d.type, d.uploaded_at, d.uploader_id, c.name AS category
    FROM documents d
    LEFT JOIN categories c ON d.category_id = c.id
    WHERE d.original_name ILIKE $1 OR d.filename ILIKE $1 OR c.name ILIKE $1 OR CAST(d.uploader_id AS TEXT) ILIKE $1
    ORDER BY d.uploaded_at DESC
    LIMIT $2 OFFSET $3
  `, [`%${query}%`, PAGE_SIZE, offset]);
  if (res.rows.length === 0) {
    await ctx.reply("Ничего не найдено по вашему запросу.");
    return;
  }
  const list = res.rows.map((doc: { id: number; original_name?: string; filename?: string; type: string; uploaded_at?: string | Date; uploader_id?: number; category?: string; }, i: number) =>
    `#${offset + i + 1}  ${doc.original_name || doc.filename}\nКатегория: ${doc.category || "—"}\nТип: ${doc.type}\nЗагружен: ${doc.uploaded_at ? new Date(doc.uploaded_at).toLocaleString() : ""}\nUploader ID: ${doc.uploader_id}`
  ).join("\n\n");
  const buttons = [];
  if (page > 0) buttons.push("⬅️ Назад");
  if ((offset + PAGE_SIZE) < total) buttons.push("➡️ Далее");
  await ctx.reply(list, buttons.length ? Markup.keyboard([buttons, ["Меню"]]).oneTime().resize() : Markup.keyboard([["Меню"]]).oneTime().resize());
}
