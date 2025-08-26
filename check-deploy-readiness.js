#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

console.log('🔍 Проверка готовности проекта к деплою на Render...\n');

const checks = [
  {
    name: 'Dockerfile',
    path: './Dockerfile',
    required: true
  },
  {
    name: '.dockerignore',
    path: './.dockerignore',
    required: true
  },
  {
    name: 'render.yaml',
    path: './render.yaml',
    required: true
  },
  {
    name: 'package.json',
    path: './package.json',
    required: true
  },
  {
    name: 'tsconfig.json',
    path: './tsconfig.json',
    required: true
  },
  {
    name: 'src/index.ts',
    path: './src/index.ts',
    required: true
  }
];

let allPassed = true;

checks.forEach(check => {
  try {
    if (fs.existsSync(check.path)) {
      console.log(`✅ ${check.name} - найден`);
    } else if (check.required) {
      console.log(`❌ ${check.name} - НЕ НАЙДЕН (обязательный)`);
      allPassed = false;
    } else {
      console.log(`⚠️  ${check.name} - не найден (необязательный)`);
    }
  } catch (error) {
    console.log(`❌ ${check.name} - ошибка проверки: ${error.message}`);
    allPassed = false;
  }
});

console.log('\n📋 Проверка зависимостей...');
try {
  const packageJson = JSON.parse(fs.readFileSync('./package.json', 'utf8'));
  
  // Проверяем наличие основных зависимостей
  const requiredDeps = ['telegraf', 'pg', 'express'];
  requiredDeps.forEach(dep => {
    if (packageJson.dependencies && packageJson.dependencies[dep]) {
      console.log(`✅ Зависимость ${dep} - найдена`);
    } else {
      console.log(`❌ Зависимость ${dep} - НЕ НАЙДЕНА`);
      allPassed = false;
    }
  });
  
  // Проверяем скрипты
  if (packageJson.scripts && packageJson.scripts.start) {
    console.log('✅ Скрипт start - найден');
  } else {
    console.log('❌ Скрипт start - НЕ НАЙДЕН');
    allPassed = false;
  }
  
} catch (error) {
  console.log(`❌ Ошибка чтения package.json: ${error.message}`);
  allPassed = false;
}

console.log('\n🔧 Проверка TypeScript конфигурации...');
try {
  const tsConfig = JSON.parse(fs.readFileSync('./tsconfig.json', 'utf8'));
  if (tsConfig.compilerOptions && tsConfig.compilerOptions.outDir) {
    console.log(`✅ TypeScript outDir настроен: ${tsConfig.compilerOptions.outDir}`);
  } else {
    console.log('⚠️ TypeScript outDir не настроен');
  }
} catch (error) {
  console.log(`❌ Ошибка чтения tsconfig.json: ${error.message}`);
  allPassed = false;
}

console.log('\n📁 Проверка структуры проекта...');
const requiredDirs = ['src', 'src/bot', 'src/utils'];
requiredDirs.forEach(dir => {
  if (fs.existsSync(dir)) {
    console.log(`✅ Директория ${dir} - найдена`);
  } else {
    console.log(`❌ Директория ${dir} - НЕ НАЙДЕНА`);
    allPassed = false;
  }
});

console.log('\n' + '='.repeat(50));
if (allPassed) {
  console.log('🎉 Проект готов к деплою на Render!');
  console.log('\n📝 Следующие шаги:');
  console.log('1. Зарегистрируйтесь на render.com');
  console.log('2. Подключите GitHub репозиторий');
  console.log('3. Создайте PostgreSQL базу данных');
  console.log('4. Настройте переменные окружения');
  console.log('5. Запустите деплой');
} else {
  console.log('❌ Проект НЕ готов к деплою. Исправьте указанные проблемы.');
}
console.log('='.repeat(50));
