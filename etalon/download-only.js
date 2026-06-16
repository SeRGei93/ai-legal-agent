/**
 * Полный цикл: сбор списков + скачивание с переавторизацией.
 * Переавторизуется каждые BATCH_SIZE документов чтобы cookies не истекали.
 * Запуск: node download-only.js
 */
import EtalonParser from './parser.js';
import * as cheerio from 'cheerio';
import dotenv from 'dotenv';
import fs from 'fs-extra';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '.env') });

const DOCS_LIST_FILE = path.join(__dirname, 'docs-list.json');
const BATCH_SIZE = 3000;
const CONCURRENCY = 3;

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

async function fetchHtml(url, cookieString, userAgent) {
  const resp = await fetch(url, {
    headers: {
      'Cookie': cookieString,
      'User-Agent': userAgent,
      'Accept': 'text/html',
    },
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return await resp.text();
}

function parseDocListFromHtml(html) {
  const $ = cheerio.load(html);
  const docs = [];
  $('.ui-table-row').each((_, row) => {
    const $row = $(row);
    const docLink = $row.find('a.docLink[href*="/document/"]');
    if (docLink.length === 0) return;
    const title = docLink.html().replace(/<i>.*?<\/i>/g, '').replace(/<[^>]*>/g, '').trim();
    const regnumEl = $row.find('[data-regnum]');
    const regnum = regnumEl.length ? regnumEl.attr('data-regnum') : null;
    const href = docLink.attr('href');
    const fullUrl = href.startsWith('http') ? href : `https://etalonline.by${href}`;
    docs.push({ url: fullUrl, title, regnum });
  });
  return docs;
}

function parsePaginationUrls(html, baseUrl) {
  const $ = cheerio.load(html);
  const pages = new Set();
  $('a[href*="PAGEN_1="]').each((_, el) => {
    const href = $(el).attr('href');
    const match = href.match(/PAGEN_1=(\d+)/);
    if (match) pages.add(parseInt(match[1]));
  });
  if (pages.size === 0) return [];
  const separator = baseUrl.includes('?') ? '&' : '?';
  return Array.from(pages).sort((a, b) => a - b)
    .filter(p => p > 1)
    .map(p => `${baseUrl}${separator}PAGEN_1=${p}`);
}

async function collectDocumentLists(cookieString, userAgent, urls) {
  const allDocs = new Map();
  for (let ci = 0; ci < urls.length; ci++) {
    const { url, category } = urls[ci];
    try {
      const html = await fetchHtml(url, cookieString, userAgent);
      const docs = parseDocListFromHtml(html);
      const pageUrls = parsePaginationUrls(html, url);

      for (const pageUrl of pageUrls) {
        await new Promise(r => setTimeout(r, 200 + Math.floor(Math.random() * 300)));
        try {
          const pageHtml = await fetchHtml(pageUrl, cookieString, userAgent);
          const pageDocs = parseDocListFromHtml(pageHtml);
          docs.push(...pageDocs);
        } catch (e) {
          console.error(`  Ошибка страницы ${pageUrl}: ${e.message}`);
        }
      }

      let newCount = 0;
      for (const doc of docs) {
        if (doc.regnum && !allDocs.has(doc.regnum)) {
          allDocs.set(doc.regnum, doc);
          newCount++;
        }
      }
      console.log(`[${ci + 1}/${urls.length}] ${category}: ${docs.length} найдено, ${newCount} новых (всего ${allDocs.size})`);
    } catch (error) {
      console.error(`Ошибка категории "${category}": ${error.message}`);
    }
  }
  return allDocs;
}

async function downloadBatch(docs, cookieString, userAgent, documentsPath) {
  let processed = 0;
  let errors = 0;
  let skipped = 0;
  let consecutiveHtmlErrors = 0;
  let idx = 0;

  async function worker() {
    while (idx < docs.length) {
      const i = idx++;
      const doc = docs[i];

      const safeName = doc.title
        .replace(/[<>:"/\\|?*]/g, '_')
        .replace(/\s+/g, '_')
        .replace(/\.$/, '')
        .substring(0, 100);
      const folderName = `${doc.regnum || 'unknown'}_${safeName}`;
      const folderPath = path.join(documentsPath, folderName);

      const docxExists = await fs.pathExists(path.join(folderPath, 'document.docx'));
      const docExists = await fs.pathExists(path.join(folderPath, 'document.doc'));
      if (docxExists || docExists) {
        skipped++;
        continue;
      }

      if (!doc.regnum) { errors++; continue; }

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
            consecutiveHtmlErrors++;
            if (consecutiveHtmlErrors >= 10) {
              throw new Error('SESSION_EXPIRED');
            }
            errors++;
            continue;
          }
          ext = 'bin';
        }

        consecutiveHtmlErrors = 0;

        await fs.ensureDir(folderPath);
        await fs.writeFile(path.join(folderPath, `document.${ext}`), buffer);
        await fs.writeJson(path.join(folderPath, 'metadata.json'), {
          title: doc.title, url: doc.url,
          parsed_at: new Date().toISOString(), folder_name: folderName,
        }, { spaces: 2 });

        processed++;
        if (processed % 100 === 0) {
          console.log(`  ${processed} скачано, ${skipped} пропущено, ${errors} ошибок`);
        }
      } catch (error) {
        if (error.message === 'SESSION_EXPIRED') throw error;
        errors++;
      }

      await new Promise(r => setTimeout(r, 200 + Math.floor(Math.random() * 400)));
    }
  }

  const workers = [];
  for (let w = 0; w < CONCURRENCY; w++) workers.push(worker());

  try {
    await Promise.all(workers);
  } catch (e) {
    if (e.message === 'SESSION_EXPIRED') {
      return { processed, skipped, errors, expired: true, resumeIdx: idx };
    }
    throw e;
  }

  return { processed, skipped, errors, expired: false };
}

async function createParser() {
  const parser = new EtalonParser({
    headless: process.env.HEADLESS !== 'false',
    timeout: 60000,
    humanDelay: { min: 2000, max: 4000 },
  });
  await parser.init();
  await parser.authenticate(process.env.ETALON_USER, process.env.ETALON_PASSWORD);
  return parser;
}

async function getCookies(parser) {
  const cookies = await parser.page.cookies();
  return {
    cookieString: cookies.map(c => `${c.name}=${c.value}`).join('; '),
    userAgent: parser.options.userAgent,
  };
}

async function main() {
  const username = process.env.ETALON_USER;
  const password = process.env.ETALON_PASSWORD;
  if (!username || !password) {
    throw new Error('ETALON_USER / ETALON_PASSWORD не найдены в .env');
  }

  const documentsPath = process.env.DOCUMENTS_PATH || path.join(__dirname, 'documents');

  // ===== Фаза 1: сбор списков (или загрузка из кэша) =====
  let allDocs;
  if (await fs.pathExists(DOCS_LIST_FILE)) {
    const list = await fs.readJson(DOCS_LIST_FILE);
    allDocs = list;
    console.log(`Загружено ${allDocs.length} документов из кэша ${DOCS_LIST_FILE}`);
  } else {
    console.log('=== Фаза 1: сбор списков документов (fetch) ===');
    const parser = await createParser();
    const { cookieString, userAgent } = await getCookies(parser);
    await parser.close();

    const urls = await loadUrlsFromFile();
    const docsMap = await collectDocumentLists(cookieString, userAgent, urls);
    allDocs = Array.from(docsMap.values());

    // Кэшируем
    await fs.writeJson(DOCS_LIST_FILE, allDocs);
    console.log(`\nВсего уникальных: ${allDocs.length}, сохранено в ${DOCS_LIST_FILE}`);
  }

  // ===== Фаза 2: скачивание батчами =====
  console.log(`\n=== Фаза 2: скачивание ${allDocs.length} документов ===`);

  let totalProcessed = 0, totalSkipped = 0, totalErrors = 0;
  let offset = 0;

  while (offset < allDocs.length) {
    const batch = allDocs.slice(offset, offset + BATCH_SIZE);
    const batchNum = Math.floor(offset / BATCH_SIZE) + 1;
    const totalBatches = Math.ceil(allDocs.length / BATCH_SIZE);

    console.log(`\n--- Батч ${batchNum}/${totalBatches}: #${offset + 1}–${offset + batch.length} ---`);

    // Свежая авторизация
    const parser = await createParser();
    const { cookieString, userAgent } = await getCookies(parser);
    await parser.close();
    console.log('Авторизация OK');

    const stats = await downloadBatch(batch, cookieString, userAgent, documentsPath);
    totalProcessed += stats.processed;
    totalSkipped += stats.skipped;
    totalErrors += stats.errors;

    console.log(`Батч ${batchNum}: +${stats.processed} скачано, ${stats.skipped} пропущено, ${stats.errors} ошибок`);

    if (stats.expired) {
      console.log('Сессия истекла, перезапуск батча...');
      // Не сдвигаем offset — повторим с учётом уже скачанных (они будут skipped)
      continue;
    }

    offset += BATCH_SIZE;
  }

  console.log('\n=== ИТОГО ===');
  console.log(`Скачано: ${totalProcessed}`);
  console.log(`Пропущено: ${totalSkipped}`);
  console.log(`Ошибок: ${totalErrors}`);
}

main();
