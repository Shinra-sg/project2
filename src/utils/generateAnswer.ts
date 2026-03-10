import { requestQueue } from "./requestQueue";

export async function askLLM(prompt: string, model = "deepseek-r1", userId?: number): Promise<string> {
  try {
    if (userId) {
      console.log(`📥 Добавление запроса пользователя ${userId} в очередь Ollama`);
      return await requestQueue.addToQueue(userId, prompt, model);
    }
    
    console.log("⚠️ Прямой вызов Ollama без очереди (не рекомендуется для production)");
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
      console.error("Ollama API error:", response.status, errText);
      throw new Error(`Ollama API error: ${response.status} - ${errText}`);
    }

    const data = await response.json();
    console.log("Ollama raw response:", data);
    let answer = data.response?.trim();
    if (!answer) {
      console.error("Ollama: поле response отсутствует", data);
      return "Не удалось получить ответ от ИИ.";
    }
    answer = answer.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    return answer || "Не удалось получить ответ от ИИ.";
  } catch (e) {
    console.error("Ошибка при обращении к Ollama:", e);
    throw e;
  }
}
    