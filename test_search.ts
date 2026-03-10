import { hybridSearch } from './src/utils/hybridSearch';
import { askLLM } from './src/utils/generateAnswer';

async function testSearch() {
  try {
    console.log('🔍 Тестирую гибридный поиск...');
    
    const query = 'как настроить vpn';
    console.log(`Запрос: "${query}"`);
    
    const results = await hybridSearch(query, { maxResults: 5 });
    console.log(`Найдено результатов: ${results.length}`);
    
    if (results.length > 0) {
      console.log('\n📄 Результаты поиска:');
      results.forEach((result, index) => {
        console.log(`\n[${index + 1}] Файл: ${result.filename}`);
        console.log(`Тип поиска: ${result.search_type}`);
        console.log(`Скор: ${result.score}`);
        console.log(`Содержание: ${result.content.substring(0, 200)}...`);
      });
      
      // Тестируем генерацию ответа
      console.log('\n🤖 Тестирую генерацию ответа...');
      const context = results.map((r, i) => `Фрагмент #${i+1}: ${r.content}`).join("\n\n");
      const prompt = `Ты — помощник по внутренним инструкциям компании. Используй только приведённые ниже фрагменты для ответа на вопрос пользователя. Если ответа нет в этих фрагментах — так и скажи. Сформулируй короткое пояснение или резюме на основе найденных фрагментов, не добавляй ничего от себя.\n\nФрагменты:\n${context}\n\nВопрос: ${query}\n\nКраткий ответ:`;
      
      console.log('Отправляю запрос к Ollama...');
      const answer = await askLLM(prompt, "deepseek-r1");
      console.log('\n✅ Ответ от ИИ:');
      console.log(answer);
      
    } else {
      console.log('❌ Результаты поиска не найдены');
    }
    
  } catch (error) {
    console.error('❌ Ошибка при тестировании:', error);
  }
}

testSearch();
