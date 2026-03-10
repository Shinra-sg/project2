import { Telegraf, Context, Markup } from "telegraf";
import { searchInstructions } from "../utils/search";
import { searchInstructionsWithAccess, hasAnyAccess } from "../utils/searchWithAccess";
import { hybridSearch, smartSearch, SearchResult } from "../utils/hybridSearch";
import { askLLM } from "../utils/generateAnswer";
import { formatSearchResults, formatSummary } from "../utils/formatSources";
import { formatSearchResultsPlain, formatSummaryPlain } from "../utils/formatSourcesPlain";
import { 
  logSearch, 
  getUserAnalytics, 
  addToFavorites, 
  removeFromFavorites, 
  getUserSearchHistory,
  getPopularQueries 
} from "../utils/analytics";
import { performFullCleanup, getDatabaseStats } from "../utils/cleanup";
import { 
  getDocumentByOriginalName, 
  documentFileExists, 
  getDocumentFileSize, 
  formatFileSize, 
  getMimeType,
  createDownloadableCopy,
  cleanupTempFiles
} from "../utils/documentDownload";

export function startBot() {
  const token = process.env.BOT_TOKEN;
  if (!token) throw new Error("BOT_TOKEN is not defined in .env");

  const bot = new Telegraf(token);
  
  const userSearchResults = new Map<number, SearchResult[]>();
  
  const lastBotMessages = new Map<number, number[]>();
  
  const activeRequests = new Map<number, number>(); // userId -> timestamp
  
  const userLocks = new Map<number, Promise<any>>();
  
  function logAction(action: string, userId?: number, details?: any) {
    console.log(`[${new Date().toISOString()}] Action: ${action}, User: ${userId}, Details:`, details);
  }
  
  async function acquireUserLock(userId: number): Promise<boolean> {
    if (activeRequests.has(userId)) {
      console.log(`[${new Date().toISOString()}] 🔒 Пользователь ${userId} уже обрабатывает запрос, пропускаем`);
      return false;
    }
    
    activeRequests.set(userId, Date.now());
    console.log(`[${new Date().toISOString()}] 🔒 Блокировка установлена для пользователя ${userId}`);
    
    setTimeout(() => {
      if (activeRequests.has(userId)) {
        console.log(`[${new Date().toISOString()}] ⏰ Автоматическое снятие блокировки для пользователя ${userId}`);
        activeRequests.delete(userId);
      }
    }, 60000);
    
    return true;
  }
  
  function releaseUserLock(userId: number) {
    if (activeRequests.has(userId)) {
      activeRequests.delete(userId);
      console.log(`[${new Date().toISOString()}] ✅ Блокировка снята для пользователя ${userId}`);
    }
  }
  
  async function deleteLastBotMessages(ctx: Context) {
    const userId = ctx.from?.id;
    if (userId && lastBotMessages.has(userId)) {
      const messagesToDelete = lastBotMessages.get(userId)!;
      console.log(`[${new Date().toISOString()}] 🗑️ Удаление ${messagesToDelete.length} сообщений для пользователя ${userId}`);
      
      let deletedCount = 0;
      for (const msgId of messagesToDelete) {
        try {
          await ctx.telegram.deleteMessage(ctx.chat!.id, msgId);
          deletedCount++;
          console.log(`[${new Date().toISOString()}] ✅ Удалено сообщение ${msgId} для пользователя ${userId}`);
        } catch (e) {
          console.log(`[${new Date().toISOString()}] ⚠️ Сообщение ${msgId} уже удалено или не найдено для пользователя ${userId}`);
        }
      }
      
      console.log(`[${new Date().toISOString()}] 📊 Удалено ${deletedCount}/${messagesToDelete.length} сообщений для пользователя ${userId}`);
      lastBotMessages.delete(userId);
    }
  }

  async function updateLastMessageWithButtons(ctx: Context, text: string, buttons: any) {
    const userId = ctx.from?.id;
    if (!userId) return;

    if (lastBotMessages.has(userId)) {
      const messagesToDelete = lastBotMessages.get(userId)!;
      if (messagesToDelete.length > 1) {
        for (let i = 0; i < messagesToDelete.length - 1; i++) {
          try {
            await ctx.telegram.deleteMessage(ctx.chat!.id, messagesToDelete[i]);
          } catch (e) {
          }
        }
        const lastMessageId = messagesToDelete[messagesToDelete.length - 1];
        lastBotMessages.set(userId, [lastMessageId]);
      }
    }

    try {
      await ctx.telegram.editMessageText(
        ctx.chat!.id,
        lastBotMessages.get(userId)?.[0],
        undefined,
        text,
        {
          parse_mode: 'Markdown',
          ...buttons
        }
      );
    } catch (e) {
      const newMsg = await ctx.reply(text, {
        parse_mode: 'Markdown',
        ...buttons
      });
      lastBotMessages.set(userId, [newMsg.message_id]);
    }
  }

  async function scheduleCleanup() {
    setInterval(async () => {
      try {
        console.log("🧹 Запуск плановой очистки системы...");
        const cleanupResult = await performFullCleanup();
        
        if (cleanupResult.success) {
          console.log(`✅ Плановая очистка завершена: ${cleanupResult.message}`);
        } else {
          console.warn(`⚠️ Плановая очистка завершена с ошибками: ${cleanupResult.message}`);
        }
        
        const stats = await getDatabaseStats();
        console.log(`📊 Статистика после очистки: ${stats.totalSize} общий размер`);
        
      } catch (error) {
        console.error("❌ Ошибка при плановой очистке:", error);
      }
    }, 24 * 60 * 60 * 1000); // 24 часа
    
    setInterval(() => {
      try {
        const now = Date.now();
        let cleanedCount = 0;
        
        for (const [userId, timestamp] of activeRequests.entries()) {
          if (now - timestamp > 120000) { // 2 минуты
            activeRequests.delete(userId);
            cleanedCount++;
          }
        }
        
        if (cleanedCount > 0) {
          console.log(`🧹 Очищено ${cleanedCount} зависших блокировок пользователей`);
        }
        
        console.log(`📊 Активных блокировок: ${activeRequests.size}`);
        
      } catch (error) {
        console.error("❌ Ошибка при очистке блокировок:", error);
      }
    }, 5 * 60 * 1000); // 5 минут
  }

  bot.start(async (ctx: Context) => {
    const welcomeMessage = `🎯 *Добро пожаловать в AI-помощник!*

Я — ваш персональный ассистент для поиска информации в корпоративных документах.

*Что я умею:*
• 🔍 Быстро находить нужную информацию
• 🤖 Генерировать краткие ответы на основе документов
• 📄 Показывать источники и цитаты
• 📁 Предоставлять доступ к исходным файлам

*Как использовать:*
Нажмите "🔍 Задать вопрос" или просто напишите ваш вопрос, и я найду релевантную информацию в инструкциях компании.

*Доступные команды:*
• /help — справка
• /about — о проекте`;

    const msg = await ctx.reply(welcomeMessage, {
      parse_mode: 'Markdown',
      ...Markup.keyboard([
        ["🔍 Задать вопрос"],
        ["ℹ️ Помощь", "🤖 О проекте"]
      ]).resize()
    });
    
    const userId = ctx.from?.id;
    if (userId) {
      lastBotMessages.set(userId, [msg.message_id]);
    }
  });

  bot.hears("Помощь", async (ctx: Context) => {
    const userId = ctx.from?.id;
    logAction("help_button", userId, { button: "Помощь" });
    
    const helpMessage = `ℹ️ *Справка по использованию AI-помощника*

*Как задать вопрос:*
1. Нажмите "🔍 Задать вопрос" или просто напишите ваш вопрос
2. Я найду релевантную информацию в документах
3. Предоставлю краткий ответ с источниками

*Примеры вопросов:*
• "Как настроить VPN?"
• "Правила безопасности при работе"
• "Процедура отпуска"
• "Документы для оформления"

*Дополнительные возможности:*
• 📄 "Показать источники" — полный текст найденных фрагментов
• 📁 "Скачать файл" — доступ к исходным документам
• 🔄 "Задать вопрос" — новый поиск

*Если не нашел ответ:*
Обратитесь к администратору для уточнения запроса или добавления новых документов.`;

    const buttons = Markup.inlineKeyboard([
      [Markup.button.callback("🔍 Задать вопрос", "ask_question")],
      [Markup.button.callback("🤖 О проекте", "about")]
    ]);

    if (userId && lastBotMessages.has(userId)) {
      await updateLastMessageWithButtons(ctx, helpMessage, buttons);
    } else {
      const msg = await ctx.reply(helpMessage, {
        parse_mode: 'Markdown',
        ...buttons
      });
      lastBotMessages.set(userId!, [msg.message_id]);
    }
  });

  bot.hears("О проекте", async (ctx: Context) => {
    const userId = ctx.from?.id;
    logAction("about_button", userId, { button: "О проекте" });
    
    const aboutMessage = `🤖 *О проекте AI-помощника*

*Назначение:*
Этот бот помогает сотрудникам быстро находить нужную информацию в корпоративных документах с помощью искусственного интеллекта.

*Технологии:*
• 🔍 Векторный поиск (RAG)
• 🤖 Локальная модель ИИ (Ollama)
• 📊 PostgreSQL с расширением pgvector
• 📄 Поддержка PDF и Markdown

*Возможности:*
• Мгновенный поиск по документам
• Семантический анализ запросов
• Генерация кратких ответов
• Доступ к исходным файлам
• Разграничение доступа к документам

*Разработка:*
Проект создан для повышения эффективности работы сотрудников и быстрого доступа к корпоративной информации.`;

    const buttons = Markup.inlineKeyboard([
      [Markup.button.callback("🔍 Задать вопрос", "ask_question")],
      [Markup.button.callback("ℹ️ Помощь", "help")]
    ]);

    if (userId && lastBotMessages.has(userId)) {
      await updateLastMessageWithButtons(ctx, aboutMessage, buttons);
    } else {
      const msg = await ctx.reply(aboutMessage, {
        parse_mode: 'Markdown',
        ...buttons
      });
      lastBotMessages.set(userId!, [msg.message_id]);
    }
  });

  bot.hears("🔍 Задать вопрос", async (ctx: Context) => {
    const userId = ctx.from?.id;
    logAction("ask_question_button", userId, { button: "🔍 Задать вопрос" });
    
    const askMessage = `🔍 *Задайте ваш вопрос*

Просто напишите ваш вопрос, и я найду релевантную информацию в корпоративных документах.

*Примеры вопросов:*
• "Как настроить VPN для удаленной работы?"
• "Какие документы нужны для оформления отпуска?"
• "Правила безопасности при работе с данными"
• "Процедура получения доступа к системе"

*Советы для лучшего поиска:*
• Используйте ключевые слова
• Задавайте конкретные вопросы
• Указывайте контекст, если необходимо

*Готов к поиску!* 🚀`;

    const buttons = Markup.removeKeyboard();
    
    if (userId && lastBotMessages.has(userId)) {
      await updateLastMessageWithButtons(ctx, askMessage, buttons);
    } else {
      const msg = await ctx.reply(askMessage, {
        parse_mode: 'Markdown',
        ...buttons
      });
      lastBotMessages.set(userId!, [msg.message_id]);
    }
  });

  bot.hears("Задать вопрос", async (ctx: Context) => {
    const userId = ctx.from?.id;
    logAction("ask_question_button", userId, { button: "Задать вопрос" });
    
    const askMessage = `🔍 *Задайте ваш вопрос*

Просто напишите ваш вопрос, и я найду релевантную информацию в корпоративных документах.

*Примеры вопросов:*
• "Как настроить VPN для удаленной работы?"
• "Какие документы нужны для оформления отпуска?"
• "Правила безопасности при работе с данными"
• "Процедура получения доступа к системе"

*Советы для лучшего поиска:*
• Используйте ключевые слова
• Задавайте конкретные вопросы
• Указывайте контекст, если необходимо

*Готов к поиску!* 🚀`;

    const buttons = Markup.removeKeyboard();
    
    if (userId && lastBotMessages.has(userId)) {
      await updateLastMessageWithButtons(ctx, askMessage, buttons);
    } else {
      const msg = await ctx.reply(askMessage, {
        parse_mode: 'Markdown',
        ...buttons
      });
      lastBotMessages.set(userId!, [msg.message_id]);
    }
  });

  bot.command("help", async (ctx: Context) => {
    const msg = await ctx.reply(
      "ℹ️ Просто напишите свой вопрос, и я попробую найти ответ в инструкциях."
    );
    const userId = ctx.from?.id;
    if (userId) {
      lastBotMessages.set(userId, [msg.message_id]);
    }
  });

  bot.command("queue", async (ctx: Context) => {
    const userId = ctx.from?.id;
    if (!userId) return;
    
    const username = ctx.from?.username;
    if (!username || !["shinra", "admin"].includes(username.toLowerCase())) {
      await ctx.reply("❌ У вас нет доступа к этой команде");
      return;
    }
    
    try {
      const { requestQueue } = await import("../utils/requestQueue");
      const stats = requestQueue.getStats();
      
      const queueMessage = `📊 *Статистика очереди запросов*

*Общая статистика:*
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

      await ctx.reply(queueMessage, {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback("🧹 Очистить очередь", "clear_queue")],
          [Markup.button.callback("📊 Обновить статистику", "refresh_queue_stats")]
        ])
      });
      
    } catch (error) {
      console.error("Ошибка при получении статистики очереди:", error);
      await ctx.reply("❌ Ошибка при получении статистики очереди");
    }
  });

  bot.on("text", async (ctx: Context) => {
    const userId = ctx.from?.id;
    if (!userId) return;
    
    const messageText = ctx.message && "text" in ctx.message ? ctx.message.text : "";
    logAction("text_message", userId, { text: messageText.substring(0, 50) + "..." });
    
    const isMenuCommand = ["🔍 Задать вопрос", "ℹ️ Помощь", "🤖 О проекте", "Задать вопрос", "Помощь", "О проекте"].includes(messageText);
    
    if (isMenuCommand) {
      console.log(`[${new Date().toISOString()}] 🎯 Команда меню "${messageText}" для пользователя ${userId}, пропускаем обработку как текст`);
      return;
    }
    
    if (!await acquireUserLock(userId)) {
      const busyMessage = `⏳ *У вас уже есть активный запрос*

Пожалуйста, дождитесь завершения текущего поиска перед отправкой нового вопроса.

*Что происходит:*
• Система обрабатывает ваш предыдущий запрос
• Новые вопросы будут приняты после завершения
• Обычно это занимает несколько секунд

*Совет:* Если прошло больше минуты, попробуйте отправить вопрос снова.`;
      
      await ctx.reply(busyMessage, {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback("🔄 Проверить статус", "check_status")],
          [Markup.button.callback("ℹ️ Помощь", "help")]
        ])
      });
      return;
    }
    
    if (lastBotMessages.has(userId)) {
      const messagesToDelete = lastBotMessages.get(userId)!;
      if (messagesToDelete.length > 1) {
        console.log(`[${new Date().toISOString()}] 🗑️ Удаление ${messagesToDelete.length - 1} старых сообщений для пользователя ${userId}`);
        for (let i = 0; i < messagesToDelete.length - 1; i++) {
          try {
            await ctx.telegram.deleteMessage(ctx.chat!.id, messagesToDelete[i]);
          } catch (e) {
          }
        }
        const lastMessageId = messagesToDelete[messagesToDelete.length - 1];
        lastBotMessages.set(userId, [lastMessageId]);
      }
    }

    const msg = ctx.message;
    if (!msg || !("text" in msg)) {
      const errorText = `❌ *Ошибка ввода*

Пожалуйста, отправьте текстовое сообщение с вашим вопросом.

*Примеры вопросов:*
• "Как настроить VPN?"
• "Правила безопасности"
• "Документы для отпуска"`;

      const errorButtons = Markup.inlineKeyboard([
        [Markup.button.callback("🔍 Задать вопрос", "ask_question")],
        [Markup.button.callback("ℹ️ Помощь", "help"), Markup.button.callback("🤖 О проекте", "about")]
      ]);

      if (userId && lastBotMessages.has(userId)) {
        await updateLastMessageWithButtons(ctx, errorText, errorButtons);
      } else {
        const errorMsg = await ctx.reply(errorText, {
          parse_mode: 'Markdown',
          ...errorButtons
        });
        lastBotMessages.set(userId!, [errorMsg.message_id]);
      }
      return;
    }

    const text = msg.text;
    const startTime = Date.now();
    
    const processingText = `🔍 *Обрабатываю ваш запрос...*

*Запрос:* "${text}"

⏳ Ищу релевантную информацию в документах...`;

    const processingButtons = Markup.removeKeyboard();

    let processingMsgId: number;
    if (userId && lastBotMessages.has(userId)) {
      await updateLastMessageWithButtons(ctx, processingText, processingButtons);
      processingMsgId = lastBotMessages.get(userId)![0];
    } else {
      const processingMsg = await ctx.reply(processingText, {
        parse_mode: 'Markdown',
        ...processingButtons
      });
      processingMsgId = processingMsg.message_id;
      lastBotMessages.set(userId!, [processingMsgId]);
    }

    try {
      const username = ctx.from?.username;
      let results: SearchResult[] | null = null;
      let searchType: 'vector' | 'keyword' | 'hybrid' = 'hybrid';
      
      if (username) {






        
        try {
          const hybridResults = await hybridSearch(text, { maxResults: 5 });
          results = hybridResults;
          searchType = hybridResults[0]?.search_type || 'hybrid';
          
          //вот тут векторный поиск: const vectorResults = await vectorSearch(text, 5);
          //results = vectorResults;
          //searchType = 'vector';
          
        } catch (e) {
          console.error("❌ Ошибка гибридного поиска, fallback на обычный:", e);
          const fallbackResults = await searchInstructionsWithAccess(text, username);
          results = fallbackResults.map(r => ({
            content: r.content,
            filename: r.filename,
            source_ref: r.source_ref,
            score: 1.0,
            search_type: 'vector' as const
          }));
          searchType = 'vector';
        }
      } else {
        try {
          const hybridResults = await hybridSearch(text, { maxResults: 5 });
          results = hybridResults;
          searchType = hybridResults[0]?.search_type || 'hybrid';
        } catch (e) {
          console.error("❌ Ошибка гибридного поиска, fallback на обычный:", e);
          const fallbackResults = await searchInstructions(text);
          results = fallbackResults.map(r => ({
            content: r.content,
            filename: r.filename,
            source_ref: r.source_ref,
            score: 1.0,
            search_type: 'vector' as const
          }));
          searchType = 'vector';
        }
      }
      
      if (results && results.length > 0) {
        const context = results.map((r, i) => `Фрагмент #${i+1}: ${r.content}`).join("\n\n");
        const prompt = `Ты — помощник по внутренним инструкциям компании. Используй только приведённые ниже фрагменты для ответа на вопрос пользователя. Если ответа нет в этих фрагментах — так и скажи. Сформулируй короткое пояснение или резюме на основе найденных фрагментов, не добавляй ничего от себя. Полный текст инструкции будет приведён ниже.\n\nФрагменты:\n${context}\n\nВопрос: ${text}\n\nКраткий ответ:`;
        let answer = "";
        try {
          answer = await askLLM(prompt, "deepseek-r1", userId);
        } catch (e) {
          console.error("❌ Ошибка генерации ответа ИИ:", e);
          answer = "Ошибка генерации ответа ИИ. Попробуйте переформулировать вопрос.";
        }
        
        if (userId) {
          userSearchResults.set(userId, results);
          console.log(`💾 Сохранены результаты поиска для пользователя ${userId}: ${results.length} документов`);
          results.forEach((r, i) => {
            console.log(`  [${i}] ${r.filename}`);
          });
        }
        
        const responseTime = Date.now() - startTime;
        if (userId) {
          await logSearch(userId, username, text, searchType, results.length, responseTime, true);
        }

        let summary;
        try {
          summary = formatSummary(results);
        } catch (error) {
          console.log("⚠️ Ошибка Markdown в сводке, используем plain формат:", error);
          summary = formatSummaryPlain(results);
        }

        const fullAnswer = `${answer}\n\n${summary}`;

        const answerButtons = Markup.inlineKeyboard([
          [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
          [Markup.button.callback("📄 Показать источники", "show_sources")],
          [Markup.button.callback("⭐ Добавить в избранное", `favorite_${text.substring(0, 20).replace(/[^a-zA-Zа-яА-Я0-9\s]/g, '')}`)],
          [Markup.button.callback("📋 История поиска", "search_history"), Markup.button.callback("📊 Популярные запросы", "popular_queries")],
          [Markup.button.callback("ℹ️ Помощь", "help"), Markup.button.callback("🤖 О проекте", "about")],
          ...results.map((r, index) => [Markup.button.callback(`📁 Скачать ${r.filename.substring(0, 20)}`, `download_${index}`)])
        ]);

        if (userId && lastBotMessages.has(userId)) {
          await updateLastMessageWithButtons(ctx, fullAnswer, answerButtons);
        } else {
          const answerMsg = await ctx.reply(fullAnswer, {
            parse_mode: 'Markdown',
            ...answerButtons
          });
          lastBotMessages.set(userId!, [answerMsg.message_id]);
        }
      } else {
        const noResultsText = `🔍 *Результаты поиска*

*Запрос:* "${text}"

❌ *Информация не найдена*

К сожалению, в документах не найдена информация по вашему запросу.

*Возможные причины:*
• Запрос слишком специфичный
• Информация может быть в других документах
• Необходимо переформулировать вопрос

*Что делать:*
• Попробуйте переформулировать вопрос
• Используйте другие ключевые слова
• Обратитесь к администратору для добавления документов`;

        const noResultsButtons = Markup.inlineKeyboard([
          [Markup.button.callback("🔍 Задать вопрос", "ask_question")],
          [Markup.button.callback("ℹ️ Помощь", "help"), Markup.button.callback("🤖 О проекте", "about")]
        ]);

        if (userId && lastBotMessages.has(userId)) {
          await updateLastMessageWithButtons(ctx, noResultsText, noResultsButtons);
        } else {
          const noResultsMsg = await ctx.reply(noResultsText, {
            parse_mode: 'Markdown',
            ...noResultsButtons
          });
          lastBotMessages.set(userId!, [noResultsMsg.message_id]);
        }
      }
    } catch (error) {
      console.error("❌ Ошибка при обработке запроса:", error);
      const errorText = `❌ *Произошла ошибка*

При обработке вашего запроса произошла ошибка.

*Что делать:*
• Попробуйте повторить запрос
• Обратитесь к администратору, если проблема повторяется
• Используйте кнопку "ℹ️ Помощь" для получения справки`;

      const errorButtons = Markup.inlineKeyboard([
        [Markup.button.callback("🔍 Задать вопрос", "ask_question")],
        [Markup.button.callback("ℹ️ Помощь", "help")]
      ]);

      if (userId && lastBotMessages.has(userId)) {
        await updateLastMessageWithButtons(ctx, errorText, errorButtons);
      } else {
        const errorMsg = await ctx.reply(errorText, {
          parse_mode: 'Markdown',
          ...errorButtons
        });
        lastBotMessages.set(userId!, [errorMsg.message_id]);
      }
    } finally {
      if (userId) {
        releaseUserLock(userId);
      }
    }
  });

  bot.action("ask_question", async (ctx) => {
    try {
      logAction("ask_question", ctx.from?.id);
      await ctx.answerCbQuery();
      
      const askMessage = `🔍 *Задайте ваш вопрос*

Просто напишите ваш вопрос, и я найду релевантную информацию в корпоративных документах.

*Примеры вопросов:*
• "Как настроить VPN для удаленной работы?"
• "Какие документы нужны для оформления отпуска?"
• "Правила безопасности при работе с данными"
• "Процедура получения доступа к системе"

*Советы для лучшего поиска:*
• Используйте ключевые слова
• Задавайте конкретные вопросы
• Указывайте контекст, если необходимо

*Готов к поиску!* 🚀`;

      const buttons = Markup.removeKeyboard();
      
      const userId = ctx.from?.id;
      if (userId && lastBotMessages.has(userId)) {
        await updateLastMessageWithButtons(ctx, askMessage, buttons);
      } else {
        const msg = await ctx.reply(askMessage, {
          parse_mode: 'Markdown',
          ...buttons
        });
        lastBotMessages.set(userId!, [msg.message_id]);
      }
    } catch (error) {
      console.error("Error in ask_question handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при обработке запроса");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });
  bot.action("help", async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const helpMessage = `ℹ️ *Справка по использованию AI-помощника*

*Как задать вопрос:*
1. Нажмите "🔍 Задать вопрос" или просто напишите ваш вопрос
2. Я найду релевантную информацию в документах
3. Предоставлю краткий ответ с источниками

*Примеры вопросов:*
• "Как настроить VPN?"
• "Правила безопасности при работе"
• "Процедура отпуска"
• "Документы для оформления"

*Дополнительные возможности:*
• 📄 "Показать источники" — полный текст найденных фрагментов
• 📁 "Скачать файл" — доступ к исходным документам
• 🔄 "Задать вопрос" — новый поиск

*Если не нашел ответ:*
Обратитесь к администратору для уточнения запроса или добавления новых документов.`;

      const buttons = Markup.inlineKeyboard([
        [Markup.button.callback("🔍 Задать вопрос", "ask_question")],
        [Markup.button.callback("🤖 О проекте", "about")]
      ]);

      const userId = ctx.from?.id;
      if (userId && lastBotMessages.has(userId)) {
        await updateLastMessageWithButtons(ctx, helpMessage, buttons);
      } else {
        const msg = await ctx.reply(helpMessage, {
          parse_mode: 'Markdown',
          ...buttons
        });
        lastBotMessages.set(userId!, [msg.message_id]);
      }
    } catch (error) {
      console.error("Error in help handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при показе справки");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });
  bot.action("about", async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const aboutMessage = `🤖 *О проекте AI-помощника*

*Назначение:*
Этот бот помогает сотрудникам быстро находить нужную информацию в корпоративных документах с помощью искусственного интеллекта.

*Технологии:*
• 🔍 Векторный поиск (RAG)
• 🔒 Система блокировок для предотвращения дублирования запросов
• 🤖 Локальная модель ИИ (Ollama)
• 📊 PostgreSQL с расширением pgvector
• 📄 Поддержка PDF и Markdown

*Возможности:*
• Мгновенный поиск по документам
• Семантический анализ запросов
• Генерация кратких ответов
• Доступ к исходным файлам
• Разграничение доступа к документам
• Защита от одновременных запросов

*Разработка:*
Проект создан для повышения эффективности работы сотрудников и быстрого доступа к корпоративной информации.`;

      const buttons = Markup.inlineKeyboard([
        [Markup.button.callback("🔍 Задать вопрос", "ask_question")],
        [Markup.button.callback("ℹ️ Помощь", "help")]
      ]);

      const userId = ctx.from?.id;
      if (userId && lastBotMessages.has(userId)) {
        await updateLastMessageWithButtons(ctx, aboutMessage, buttons);
      } else {
        const msg = await ctx.reply(aboutMessage, {
          parse_mode: 'Markdown',
          ...buttons
        });
        lastBotMessages.set(userId!, [msg.message_id]);
      }
    } catch (error) {
      console.error("Error in about handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при показе информации о проекте");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });
  
  bot.action("check_status", async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const userId = ctx.from?.id;
      if (!userId) return;
      
      const isActive = activeRequests.has(userId);
      
      let queuePosition = 0;
      try {
        const { requestQueue } = await import("../utils/requestQueue");
        queuePosition = requestQueue.getUserPosition(userId);
      } catch (e) {
        console.log("Не удалось получить позицию в очереди:", e);
      }
      
      const statusMessage = isActive 
        ? `⏳ *Статус запроса*

Ваш запрос обрабатывается системой.

*Что происходит:*
• Система ищет информацию в документах
• Генерирует ответ с помощью ИИ
• Подготавливает источники

${queuePosition > 0 ? `*Позиция в очереди Ollama:* ${queuePosition}` : '*Обработка ИИ завершена*'}

*Время ожидания:* Обычно 10-30 секунд

*Совет:* Дождитесь завершения текущего запроса.`
        : `✅ *Статус запроса*

У вас нет активных запросов.

*Что это значит:*
• Система готова принять новый вопрос
• Можете задать вопрос прямо сейчас
• Все предыдущие запросы завершены

*Готов к работе!* 🚀`;

      const buttons = Markup.inlineKeyboard([
        [Markup.button.callback("🔍 Задать вопрос", "ask_question")],
        [Markup.button.callback("ℹ️ Помощь", "help")]
      ]);

      if (lastBotMessages.has(userId)) {
        await updateLastMessageWithButtons(ctx, statusMessage, buttons);
      } else {
        const msg = await ctx.reply(statusMessage, {
          parse_mode: 'Markdown',
          ...buttons
        });
        lastBotMessages.set(userId, [msg.message_id]);
      }
    } catch (error) {
      console.error("Error in check_status handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при проверке статуса");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });

  bot.action("clear_queue", async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const userId = ctx.from?.id;
      if (!userId) return;
      
      const username = ctx.from?.username;
      if (!username || !["shinra", "admin"].includes(username.toLowerCase())) {
        await ctx.reply("❌ У вас нет доступа к этой функции");
        return;
      }
      
      const { requestQueue } = await import("../utils/requestQueue");
      requestQueue.clearQueue();
      
      await ctx.reply("🧹 Очередь запросов очищена администратором");
      
    } catch (error) {
      console.error("Error in clear_queue handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при очистке очереди");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });

  bot.action("refresh_queue_stats", async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const userId = ctx.from?.id;
      if (!userId) return;
      
      const username = ctx.from?.username;
      if (!username || !["shinra", "admin"].includes(username.toLowerCase())) {
        await ctx.reply("❌ У вас нет доступа к этой функции");
        return;
      }
      
      const { requestQueue } = await import("../utils/requestQueue");
      const stats = requestQueue.getStats();
      
      const queueMessage = `📊 *Статистика очереди запросов (обновлено)*

*Общая статистика:*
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

      await ctx.reply(queueMessage, {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback("🧹 Очистить очередь", "clear_queue")],
          [Markup.button.callback("📊 Обновить статистику", "refresh_queue_stats")]
        ])
      });
      
    } catch (error) {
      console.error("Error in refresh_queue_stats handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при обновлении статистики");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });
  
  bot.action("show_sources", async (ctx) => {
    try {
      logAction("show_sources", ctx.from?.id);
      await ctx.answerCbQuery();
      const userId = ctx.from?.id;
      
      if (userId && userSearchResults.has(userId)) {
        const results = userSearchResults.get(userId)!;
        
        try {
          const formattedSources = formatSearchResults(results);
          const sourcesMsg = await ctx.reply(formattedSources, { parse_mode: 'Markdown' });
          if (userId) {
            lastBotMessages.set(userId, [sourcesMsg.message_id]);
          }
        } catch (error) {
          console.log("Markdown parsing error, using plain format:", error);
          const formattedSources = formatSearchResultsPlain(results);
          const sourcesMsg = await ctx.reply(formattedSources);
          if (userId) {
            lastBotMessages.set(userId, [sourcesMsg.message_id]);
          }
        }
      } else {
        const noResultsMsg = `❌ *Нет сохраненных результатов*

У вас нет сохраненных результатов поиска.

*Что делать:*
• Выполните новый поиск, задав вопрос
• Используйте кнопку "🔍 Новый вопрос"`;

        const errorMsg = await ctx.reply(noResultsMsg, {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("ℹ️ Помощь", "help")]
          ])
        });
      }
    } catch (error) {
      console.error("Error in show_sources handler:", error);
      try {
        await ctx.answerCbQuery("❌ Произошла ошибка при показе источников");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });

  bot.action(/^favorite_(.+)$/, async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const userId = ctx.from?.id;
      if (!userId) return;
      
      const query = ctx.match[1];
      await addToFavorites(userId, query);
      
      const msg = await ctx.reply(`⭐ *Добавлено в избранное*

Запрос "${query}" успешно добавлен в ваши избранные запросы.

*Что дальше?*
• Просмотреть все избранные запросы
• Задать новый вопрос
• Обратиться к истории поиска`, {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback("⭐ Мои избранные", "my_favorites")],
          [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
          [Markup.button.callback("📋 История поиска", "search_history")]
        ])
      });
      
    } catch (error) {
      console.error("Error in favorite handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при добавлении в избранное");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });

  bot.action(/^download_(\d+)$/, async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const userId = ctx.from?.id;
      if (!userId) return;
      
      const index = parseInt(ctx.match[1]);
      
      console.log(`🔍 Попытка скачивания документа с индексом ${index} для пользователя ${userId}`);
      
      const userResults = userSearchResults.get(userId);
      if (!userResults || !userResults[index]) {
        console.log(`❌ Результаты поиска не найдены для пользователя ${userId}, индекс ${index}`);
        console.log(`📊 Доступные результаты:`, userResults ? userResults.length : 0);
        const msg = await ctx.reply(`❌ Ошибка при скачивании

Не удалось найти документ для скачивания.

Возможные причины:
• Результаты поиска устарели
• Попробуйте выполнить поиск заново`, {
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("ℹ️ Помощь", "help")]
          ])
        });
        
        return;
      }
      
      const result = userResults[index];
      const filename = result.filename;
      
      console.log(`✅ Найден документ для скачивания: ${filename}`);
      


        
      
      const documentInfo = await getDocumentByOriginalName(filename);
      if (!documentInfo) {
        const msg = await ctx.reply(`❌ Документ не найден

Документ "${filename}" не найден в базе данных.

Возможные причины:
• Документ был удален
• Ошибка в названии документа
• Проблема с базой данных`, {
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("ℹ️ Помощь", "help")]
          ])
        });
        
        return;
      }
      
      if (!documentFileExists(documentInfo)) {
        const msg = await ctx.reply(`❌ Файл не найден

Документ "${filename}" найден в базе данных, но файл отсутствует на сервере.

Возможные причины:
• Файл был перемещен или удален
• Проблема с правами доступа
• Ошибка в пути к файлу`, {
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("ℹ️ Помощь", "help")]
          ])
        });
        
        return;
      }
      
      const fileSize = getDocumentFileSize(documentInfo);
      const formattedSize = formatFileSize(fileSize);
      
      const tempPath = createDownloadableCopy(documentInfo);
      if (!tempPath) {
        const msg = await ctx.reply(`❌ Ошибка при подготовке файла

Не удалось подготовить файл "${filename}" для скачивания.

Возможные причины:
• Недостаточно места на диске
• Проблема с правами доступа
• Ошибка при копировании файла`, {
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("ℹ️ Помощь", "help")]
          ])
        });
        
        return;
      }
      
      try {
        await ctx.replyWithDocument({
          source: tempPath,
          filename: documentInfo.original_name
        }, {
          caption: `📁 Документ готов к скачиванию

Информация о файле:
• Название: ${documentInfo.original_name}
• Размер: ${formattedSize}
• Тип: ${documentInfo.type}
• Категория: ${documentInfo.category || 'Не указана'}
• Загружен: ${new Date(documentInfo.uploaded_at).toLocaleString()}

Примечание: Файл будет автоматически удален через час.`,
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("📄 Показать источники", "show_sources")],
            [Markup.button.callback("ℹ️ Помощь", "help")]
          ])
        });
        
        console.log(`✅ Документ "${documentInfo.original_name}" успешно отправлен пользователю ${userId}`);
        
        setTimeout(() => {
          cleanupTempFiles();
        }, 1000);
        
      } catch (sendError) {
        console.error('Ошибка при отправке файла:', sendError);
        
        const msg = await ctx.reply(`❌ Ошибка при отправке файла

Не удалось отправить файл "${filename}".

Возможные причины:
• Файл слишком большой (максимум 50MB)
• Проблема с сетью
• Ошибка Telegram API`, {
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("ℹ️ Помощь", "help")]
          ])
        });
        
      }
      
    } catch (error) {
      console.error("Error in download handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при скачивании документа");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });

  bot.action("my_favorites", async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const userId = ctx.from?.id;
      if (!userId) return;
      
      const userAnalytics = await getUserAnalytics(userId);
      if (!userAnalytics || !userAnalytics.favoriteQueries || userAnalytics.favoriteQueries.length === 0) {
        const msg = await ctx.reply(`⭐ *Мои избранные*

У вас пока нет избранных запросов.

*Как добавить в избранное:*
• Задайте вопрос и нажмите кнопку "⭐ Добавить в избранное"
• Ваши любимые запросы будут сохранены здесь`, {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("📋 История поиска", "search_history")]
          ])
        });
        
        return;
      }

      const favoritesText = userAnalytics.favoriteQueries.map((query: string, i: number) => 
        `${i + 1}. "${query}"`
      ).join('\n');

      const msg = await ctx.reply(`⭐ *Мои избранные*

*Ваши избранные запросы:*
${favoritesText}

*Что дальше?*
• Задать новый вопрос
• Просмотреть историю поиска
• Обратиться к помощи`, {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
          [Markup.button.callback("📋 История поиска", "search_history")],
          [Markup.button.callback("ℹ️ Помощь", "help")]
        ])
      });
      
    } catch (error) {
      console.error("Error in my_favorites handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при получении избранных");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });

  bot.action("search_history", async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const userId = ctx.from?.id;
      if (!userId) return;
      
      const history = await getUserSearchHistory(userId, 10);
      if (!history || history.length === 0) {
        const msg = await ctx.reply(`📋 *История поиска*

У вас пока нет истории поиска.

*Как появится история:*
• Задайте вопрос и получите ответ
• Ваши поисковые запросы будут сохранены здесь`, {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("⭐ Мои избранные", "my_favorites")]
          ])
        });
        
        return;
      }

      const historyText = history.map((item, i) => 
        `${i + 1}. "${item.query}" (${item.resultsCount} результатов, ${item.searchType})`
      ).join('\n');

      const msg = await ctx.reply(`📋 *История поиска*

*Ваши последние запросы:*
${historyText}

*Что дальше?*
• Задать новый вопрос
• Просмотреть избранные
• Обратиться к помощи`, {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
          [Markup.button.callback("⭐ Мои избранные", "my_favorites")],
          [Markup.button.callback("ℹ️ Помощь", "help")]
        ])
      });
      
    } catch (error) {
      console.error("Error in search_history handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при получении истории");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });

  bot.action("popular_queries", async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const userId = ctx.from?.id;
      if (!userId) return;
      
      const popular = await getPopularQueries(10);
      if (!popular || popular.length === 0) {
        const msg = await ctx.reply(`📊 *Популярные запросы*

Пока нет данных о популярных запросах.

*Как появятся данные:*
• Пользователи задают вопросы
• Система отслеживает популярность
• Здесь будут показаны самые частые запросы`, {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
            [Markup.button.callback("📋 История поиска", "search_history")]
          ])
        });
        
        return;
      }

      const popularText = popular.map((item, i) => 
        `${i + 1}. "${item.query}" (${item.count} раз)`
      ).join('\n');

      const msg = await ctx.reply(`📊 *Популярные запросы*

*Самые частые вопросы:*
${popularText}

*Что дальше?*
• Задать новый вопрос
• Просмотреть историю
• Обратиться к помощи`, {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback("🔍 Новый вопрос", "ask_question")],
          [Markup.button.callback("📋 История поиска", "search_history")],
          [Markup.button.callback("ℹ️ Помощь", "help")]
        ])
      });
      
    } catch (error) {
      console.error("Error in popular_queries handler:", error);
      try {
        await ctx.answerCbQuery("❌ Ошибка при получении популярных запросов");
      } catch (e) {
        console.error("Failed to answer callback query:", e);
      }
    }
  });

  bot.launch();
  console.log("🤖 Бот запущен");
  
  scheduleCleanup();
  console.log("🧹 Периодическая очистка запланирована (каждые 24 часа)");
  
  process.once('SIGINT', () => {
    console.log("🛑 Получен сигнал SIGINT, останавливаем бота...");
    bot.stop('SIGINT');
  });
  
  process.once('SIGTERM', () => {
    console.log("🛑 Получен сигнал SIGTERM, останавливаем бота...");
    bot.stop('SIGTERM');
  });
}