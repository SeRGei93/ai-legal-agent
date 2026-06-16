import EtalonParser from './parser.js';
import dotenv from 'dotenv';
import fs from 'fs-extra';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '.env') });

/**
 * Загрузка URL из файла urls.txt
 */
async function loadUrlsFromFile(filePath = path.join(__dirname, 'urls.txt')) {
  const content = await fs.readFile(filePath, 'utf8');
  const lines = content.split('\n');

  const urls = [];
  let currentCategory = '';

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (trimmedLine.startsWith('##')) {
      currentCategory = trimmedLine.substring(2).trim();
    } else if (trimmedLine.startsWith('http')) {
      urls.push({ url: trimmedLine, category: currentCategory || '' });
    }
  }

  return urls;
}

/**
 * Скачивание документов с etalononline.by.
 * Скачивает .docx + metadata.json для каждого документа.
 */
/**
 * Скачивание пачки документов параллельно (concurrency штук одновременно).
 * Использует cookies из browser, но fetch работает вне puppeteer.
 */
async function downloadBatch(docs, cookieString, userAgent, documentsPath, concurrency = 3) {
  let processed = 0;
  let errors = 0;
  let skipped = 0;
  let idx = 0;

  async function worker() {
    while (idx < docs.length) {
      const i = idx++;
      const doc = docs[i];

      // Проверяем существование
      const safeName = doc.title
        .replace(/[<>:"/\\|?*]/g, '_')
        .replace(/\s+/g, '_')
        .replace(/\.$/, '')
        .substring(0, 100);
      const folderName = `${doc.regnum || 'unknown'}_${safeName}`;
      const folderPath = path.join(documentsPath, folderName);

      const docxExists = await fs.pathExists(path.join(folderPath, 'document.docx'));
      const docExists = await fs.pathExists(path.join(folderPath, 'document.doc'));
      const htmlExists = await fs.pathExists(path.join(folderPath, 'index.html'));
      if (docxExists || docExists || htmlExists) {
        skipped++;
        continue;
      }

      if (!doc.regnum) {
        errors++;
        continue;
      }

      try {
        const docUrl = `https://etalonline.by/document/?regnum=${doc.regnum}&q_id=&generate=doc`;
        const resp = await fetch(docUrl, {
          headers: { 'Cookie': cookieString, 'User-Agent': userAgent },
        });

        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

        const buffer = Buffer.from(await resp.arrayBuffer());
        const header = buffer.slice(0, 4).toString('hex');
        let ext = 'docx';
        if (header.startsWith('d0cf11e0')) ext = 'doc';
        else if (!header.startsWith('504b0304')) {
          const preview = buffer.toString('utf8').substring(0, 100);
          if (preview.includes('<html') || preview.includes('<!DOCTYPE')) {
            throw new Error('Got HTML instead of doc');
          }
          ext = 'bin';
        }

        await fs.ensureDir(folderPath);
        await fs.writeFile(path.join(folderPath, `document.${ext}`), buffer);
        await fs.writeJson(path.join(folderPath, 'metadata.json'), {
          title: doc.title, url: doc.url,
          parsed_at: new Date().toISOString(), folder_name: folderName,
        }, { spaces: 2 });

        processed++;
        if (processed % 50 === 0) {
          console.log(`--- ${processed} скачано, ${skipped} пропущено, ${errors} ошибок ---`);
        }
      } catch (error) {
        errors++;
        if (errors % 10 === 0) {
          console.error(`Ошибка #${errors}: ${doc.title?.substring(0, 50)}: ${error.message}`);
        }
      }

      // Небольшая задержка: 300-800ms на воркер
      await new Promise(r => setTimeout(r, 300 + Math.floor(Math.random() * 500)));
    }
  }

  const workers = [];
  for (let w = 0; w < concurrency; w++) {
    workers.push(worker());
  }
  await Promise.all(workers);

  return { processed, skipped, errors };
}

async function main() {
  const parser = new EtalonParser({
    headless: process.env.HEADLESS !== 'false',
    timeout: 60000,
    humanDelay: { min: 2000, max: 4000 },
  });

  try {
    await parser.init();

    const username = process.env.ETALON_USER;
    const password = process.env.ETALON_PASSWORD;
    if (!username || !password) {
      throw new Error('ETALON_USER / ETALON_PASSWORD не найдены в .env');
    }

    await parser.authenticate(username, password);

    // Получаем cookies для параллельного скачивания
    const cookies = await parser.page.cookies();
    const cookieString = cookies.map(c => `${c.name}=${c.value}`).join('; ');
    const documentsPath = process.env.DOCUMENTS_PATH || path.join(__dirname, 'documents');

    const urls = await loadUrlsFromFile();
    if (urls.length === 0) {
      console.log('URL не найдены в urls.txt');
      return;
    }

    console.log(`Загружено ${urls.length} URL из urls.txt`);

    // ===== Фаза 1: собираем все списки документов =====
    console.log('\n=== Фаза 1: сбор списков документов ===');
    const allDocs = new Map(); // regnum → doc (дедупликация)

    for (let ci = 0; ci < urls.length; ci++) {
      const { url, category } = urls[ci];

      try {
        const documents = await parser.parseDocumentListWithPagination(url);
        let newCount = 0;
        for (const doc of documents) {
          if (doc.regnum && !allDocs.has(doc.regnum)) {
            allDocs.set(doc.regnum, doc);
            newCount++;
          }
        }
        console.log(`[${ci + 1}/${urls.length}] ${category}: ${documents.length} найдено, ${newCount} новых (всего ${allDocs.size})`);
      } catch (error) {
        console.error(`Ошибка категории "${category}": ${error.message}`);
      }
    }

    console.log(`\nВсего уникальных документов: ${allDocs.size}`);

    // Сохраняем список для download-only.js
    const docsListFile = path.join(__dirname, 'docs-list.json');
    await fs.writeJson(docsListFile, Array.from(allDocs.values()), { spaces: 0 });
    console.log(`Список сохранён: ${docsListFile}`);

    // ===== Фаза 2: параллельное скачивание =====
    console.log('\n=== Фаза 2: скачивание .docx ===');

    // Перелогиниваемся для свежих cookies (старые могли истечь за Фазу 1)
    console.log('Обновляем cookies...');
    await parser.authenticate(username, password);
    const freshCookies = await parser.page.cookies();
    const freshCookieString = freshCookies.map(c => `${c.name}=${c.value}`).join('; ');
    await parser.close();

    const docs = Array.from(allDocs.values());
    const stats = await downloadBatch(docs, freshCookieString, parser.options.userAgent, documentsPath, 3);

    console.log('\n=== ИТОГО ===');
    console.log(`Скачано: ${stats.processed}`);
    console.log(`Пропущено (уже есть): ${stats.skipped}`);
    console.log(`Ошибок: ${stats.errors}`);

  } catch (error) {
    console.error('Критическая ошибка:', error.message);
  } finally {
    await parser.close();
  }
}

main();
