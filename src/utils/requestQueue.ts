/**
 * Система очереди запросов для предотвращения перегрузки Ollama
 * Обеспечивает стабильную работу при множественных одновременных запросах
 */

export interface QueuedRequest {
  id: string;
  userId: number;
  prompt: string;
  model: string;
  timestamp: number;
  priority: number; // 1 - высокий, 2 - средний, 3 - низкий
  resolve: (value: string) => void;
  reject: (error: Error) => void;
}

export interface QueueStats {
  totalRequests: number;
  activeRequests: number;
  queuedRequests: number;
  averageWaitTime: number;
  maxWaitTime: number;
}

class RequestQueue {
  private queue: QueuedRequest[] = [];
  private activeRequests = new Set<string>();
  private maxConcurrentRequests: number;
  private maxQueueSize: number;
  private requestTimeout: number;
  private stats = {
    totalRequests: 0,
    completedRequests: 0,
    failedRequests: 0,
    totalWaitTime: 0
  };

  constructor(
    maxConcurrentRequests: number = 3, // Максимум 3 запроса к Ollama одновременно
    maxQueueSize: number = 20,         // Максимум 20 запросов в очереди
    requestTimeout: number = 120000    // Таймаут 2 минуты
  ) {
    this.maxConcurrentRequests = maxConcurrentRequests;
    this.maxQueueSize = maxQueueSize;
    this.requestTimeout = requestTimeout;
    
    this.processQueue();
  }

  /**
   * Добавляет запрос в очередь
   */
  async addToQueue(
    userId: number, 
    prompt: string, 
    model: string = "deepseek-r1",
    priority: number = 2
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const requestId = `${userId}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      if (this.queue.length >= this.maxQueueSize) {
        reject(new Error("Очередь запросов переполнена. Попробуйте позже."));
        return;
      }

      const queuedRequest: QueuedRequest = {
        id: requestId,
        userId,
        prompt,
        model,
        timestamp: Date.now(),
        priority,
        resolve,
        reject
      };

      this.insertWithPriority(queuedRequest);
      
      this.stats.totalRequests++;
      
      console.log(`📥 Запрос ${requestId} добавлен в очередь. Позиция: ${this.queue.findIndex(r => r.id === requestId) + 1}`);
      
      setTimeout(() => {
        if (this.queue.find(r => r.id === requestId)) {
          this.removeFromQueue(requestId);
          reject(new Error("Превышено время ожидания в очереди"));
        }
      }, this.requestTimeout);
    });
  }

  /**
   * Вставляет запрос с учетом приоритета
   */
  private insertWithPriority(request: QueuedRequest) {
    const insertIndex = this.queue.findIndex(r => r.priority > request.priority);
    if (insertIndex === -1) {
      this.queue.push(request);
    } else {
      this.queue.splice(insertIndex, 0, request);
    }
  }

  /**
   * Удаляет запрос из очереди
   */
  private removeFromQueue(requestId: string) {
    const index = this.queue.findIndex(r => r.id === requestId);
    if (index !== -1) {
      this.queue.splice(index, 1);
    }
  }

  /**
   * Обрабатывает очередь запросов
   */
  private async processQueue() {
    while (true) {
      try {
        if (this.activeRequests.size >= this.maxConcurrentRequests) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }

        const request = this.queue.shift();
        if (!request) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }

        this.processRequest(request);
        
      } catch (error) {
        console.error("❌ Ошибка в обработчике очереди:", error);
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }
  }

  /**
   * Обрабатывает отдельный запрос
   */
  private async processRequest(request: QueuedRequest) {
    const { id, userId, prompt, model, resolve, reject } = request;
    
    try {
      console.log(`🚀 Обработка запроса ${id} для пользователя ${userId}`);
      
      this.activeRequests.add(id);
      
      const waitTime = Date.now() - request.timestamp;
      this.stats.totalWaitTime += waitTime;
      
      console.log(`⏱️ Время ожидания в очереди: ${waitTime}ms`);
      
      const result = await this.callOllama(prompt, model);
      
      this.activeRequests.delete(id);
      
      resolve(result);
      
      this.stats.completedRequests++;
      console.log(`✅ Запрос ${id} успешно обработан`);
      
    } catch (error) {
      console.error(`❌ Ошибка обработки запроса ${id}:`, error);
      
      this.activeRequests.delete(id);
      
      if (error instanceof Error) {
        reject(error);
      } else {
        reject(new Error(String(error)));
      }
      
      this.stats.failedRequests++;
    }
  }

  /**
   * Вызывает Ollama API
   */
  private async callOllama(prompt: string, model: string): Promise<string> {
    const response = await fetch("http://localhost:11434/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        prompt,
        stream: false,
        options: {
          stop: ["<|im_end|>"]
        }
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ollama API error: ${response.status} - ${errText}`);
    }

    const data = await response.json();
    let answer = data.response?.trim();
    
    if (!answer) {
      throw new Error("Ollama: поле response отсутствует");
    }
    
    answer = answer.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    return answer || "Не удалось получить ответ от ИИ.";
  }

  /**
   * Получает статистику очереди
   */
  getStats(): QueueStats {
    const averageWaitTime = this.stats.totalRequests > 0 
      ? this.stats.totalWaitTime / this.stats.totalRequests 
      : 0;
    
    return {
      totalRequests: this.stats.totalRequests,
      activeRequests: this.activeRequests.size,
      queuedRequests: this.queue.length,
      averageWaitTime: Math.round(averageWaitTime),
      maxWaitTime: this.requestTimeout
    };
  }

  /**
   * Получает позицию пользователя в очереди
   */
  getUserPosition(userId: number): number {
    return this.queue.findIndex(r => r.userId === userId) + 1;
  }

  /**
   * Очищает очередь (для экстренных случаев)
   */
  clearQueue() {
    this.queue.forEach(request => {
      request.reject(new Error("Очередь очищена администратором"));
    });
    this.queue = [];
    console.log("🧹 Очередь запросов очищена");
  }
}

export const requestQueue = new RequestQueue(3, 20, 120000);

export { RequestQueue };
export default requestQueue;
