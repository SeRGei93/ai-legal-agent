/**
 * Быстрый сбор regnums через fetch (без авторизации, без puppeteer).
 * 87K документов / 100 на страницу = 873 страницы ≈ 5-7 минут.
 * Результат: docs-list.json
 */
import * as cheerio from 'cheerio';
import fs from 'fs-extra';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DOCS_LIST_FILE = path.join(__dirname, 'docs-list.json');

const BASE_URL = 'https://etalonline.by/search/?search_str=&adv_s=0&s=&d=&ps=100&q_id=&documents=&days=&rn=&a=&wos=&select-tbd-val=&kw_id%5B%5D=&akt=-1&organ=-1&organ_m=or&num_pr=&date_pr=&date_pr_start=&date_pr_end=&akt_name=&r_date=&r_date_start=&r_date_end=&r_num=&akt_text2=&force=1&db%5B%5D=0&select-tbd=-1&select-tbd-multi=&select-tnpa-multi=&select-epk=-1&select-epk-multi=';

async function fetchPage(pageNum) {
  const url = pageNum === 1 ? BASE_URL : `${BASE_URL}&PAGEN_1=${pageNum}`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return await resp.text();
}

function parsePage(html) {
  const $ = cheerio.load(html);
  const docs = [];
  const seen = new Set();

  $('.ui-table-row').each((_, row) => {
    const $row = $(row);
    const docLink = $row.find('a.docLink[href*="/document/"]');
    if (docLink.length === 0) return;

    const regnumEl = $row.find('[data-regnum]');
    const regnum = regnumEl.length ? regnumEl.attr('data-regnum') : null;
    if (!regnum || seen.has(regnum)) return;
    seen.add(regnum);

    const title = docLink.html().replace(/<i>.*?<\/i>/g, '').replace(/<[^>]*>/g, '').trim();
    const href = docLink.attr('href');
    const url = href.startsWith('http') ? href : `https://etalonline.by${href}`;

    docs.push({ regnum, title, url });
  });

  return docs;
}

function getTotalCount(html) {
  const match = html.match(/id="num-res-documents">(\d+)</);
  if (!match) {
    // fallback
    const m2 = html.match(/Найдено документов\s*:\s*(?:<[^>]*>)?(\d+)/);
    return m2 ? parseInt(m2[1]) : 0;
  }
  return parseInt(match[1]);
}

async function main() {
  console.log('Загружаем первую страницу...');
  const firstHtml = await fetchPage(1);
  const total = getTotalCount(firstHtml);
  const totalPages = Math.ceil(total / 100);
  console.log(`Найдено документов: ${total}, страниц: ${totalPages}`);

  const allDocs = new Map();
  const firstDocs = parsePage(firstHtml);
  for (const doc of firstDocs) allDocs.set(doc.regnum, doc);
  console.log(`[1/${totalPages}] ${firstDocs.length} док. (всего ${allDocs.size})`);

  // Параллельно по 5 страниц
  const CONCURRENCY = 5;
  let page = 2;

  while (page <= totalPages) {
    const batch = [];
    for (let i = 0; i < CONCURRENCY && page <= totalPages; i++, page++) {
      batch.push(page);
    }

    const results = await Promise.all(batch.map(async (p) => {
      try {
        const html = await fetchPage(p);
        return { page: p, docs: parsePage(html) };
      } catch (e) {
        console.error(`  Ошибка стр. ${p}: ${e.message}`);
        return { page: p, docs: [] };
      }
    }));

    for (const { page: p, docs } of results) {
      for (const doc of docs) allDocs.set(doc.regnum, doc);
    }

    const lastPage = batch[batch.length - 1];
    if (lastPage % 50 === 0 || lastPage === totalPages) {
      console.log(`[${lastPage}/${totalPages}] всего ${allDocs.size} уникальных`);
    }
  }

  const list = Array.from(allDocs.values());
  await fs.writeJson(DOCS_LIST_FILE, list);
  console.log(`\nГотово: ${list.length} документов → ${DOCS_LIST_FILE}`);
}

main();
