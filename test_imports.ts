import { requestQueue } from "./src/utils/requestQueue";
import { askLLM } from "./src/utils/generateAnswer";
import { hybridSearch } from "./src/utils/hybridSearch";

console.log("🔍 Тестирование импортов...");

try {
  console.log("✅ requestQueue импортирован успешно");
  console.log("📊 Статистика очереди:", requestQueue.getStats());
} catch (error) {
  console.error("❌ Ошибка импорта requestQueue:", error);
}

try {
  console.log("✅ askLLM импортирован успешно");
} catch (error) {
  console.error("❌ Ошибка импорта askLLM:", error);
}

try {
  console.log("✅ hybridSearch импортирован успешно");
} catch (error) {
  console.error("❌ Ошибка импорта hybridSearch:", error);
}

console.log("✅ Тест импортов завершен");
