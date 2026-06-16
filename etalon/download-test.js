import puppeteer from 'puppeteer';
import fs from 'fs-extra';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

(async () => {
  const browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36');

  // Авторизуемся
  console.log('Logging in...');
  await page.goto('https://etalonline.by/private/user-info/', { waitUntil: 'networkidle2' });
  await page.waitForSelector('form[name="form_auth"]');

  await page.type('input[name="login"]', 'suede_macular_1l@icloud.com');
  await page.type('input[name="password"]', 'gugxum-4pihxy-kaVhiw');
  await page.click('input[name="Login"]');
  await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 15000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 2000));
  console.log('Logged in, url:', page.url());

  // Открываем документ
  console.log('Opening document...');
  await page.goto('https://etalonline.by/document/?regnum=v19402875', { waitUntil: 'networkidle2' });

  // Ищем кнопку сохранения (иконка дискеты) и ссылку .doc
  const downloadInfo = await page.evaluate(() => {
    const results = [];

    // Ищем все ссылки с .doc, download, save, format
    document.querySelectorAll('a').forEach(a => {
      const href = a.getAttribute('href') || '';
      const text = a.textContent.trim();
      const onclick = a.getAttribute('onclick') || '';

      if (href.includes('doc') || href.includes('download') || href.includes('save') ||
          href.includes('format') || href.includes('export') ||
          text.includes('.doc') || text.includes('doc') ||
          onclick.includes('doc') || onclick.includes('download') || onclick.includes('save')) {
        results.push({ tag: 'a', text, href: href.substring(0, 300), onclick: onclick.substring(0, 300) });
      }
    });

    // Ищем dropdown с форматами
    document.querySelectorAll('.dropdown-menu a, .modal a, .popup a, [class*="save"] a, [class*="download"] a, [class*="format"] a').forEach(a => {
      results.push({
        tag: 'dropdown-a',
        text: a.textContent.trim(),
        href: (a.getAttribute('href') || '').substring(0, 300),
        onclick: (a.getAttribute('onclick') || '').substring(0, 300)
      });
    });

    // Ищем кнопку дискеты
    document.querySelectorAll('button, [role="button"], .btn, [class*="save"], [class*="download"]').forEach(el => {
      const text = el.textContent.trim();
      const onclick = el.getAttribute('onclick') || '';
      const cls = el.className || '';
      if (text.includes('Сохранить') || text.includes('doc') || cls.includes('save') ||
          cls.includes('download') || onclick.includes('save') || onclick.includes('doc')) {
        results.push({
          tag: el.tagName,
          text: text.substring(0, 100),
          class: cls.substring(0, 100),
          onclick: onclick.substring(0, 300)
        });
      }
    });

    return results;
  });

  console.log('Found elements:', JSON.stringify(downloadInfo, null, 2));

  // Попробуем найти ссылку на скачивание .doc напрямую через API
  // etalonline.by обычно использует URL вида /document/?regnum=XXX&type=doc
  const cookies = await page.cookies();
  const cookieString = cookies.map(c => `${c.name}=${c.value}`).join('; ');

  // Пробуем разные URL для скачивания
  const testUrls = [
    'https://etalonline.by/document/?regnum=v19402875&type=doc',
    'https://etalonline.by/document/?regnum=v19402875&format=doc',
    'https://etalonline.by/document/?regnum=v19402875&action=download&type=doc',
    'https://etalonline.by/document/?regnum=v19402875&download=doc',
  ];

  for (const url of testUrls) {
    try {
      const resp = await page.evaluate(async (url) => {
        const r = await fetch(url, { credentials: 'include' });
        const contentType = r.headers.get('content-type') || '';
        const contentDisp = r.headers.get('content-disposition') || '';
        return {
          status: r.status,
          contentType,
          contentDisp,
          size: parseInt(r.headers.get('content-length') || '0'),
          url
        };
      }, url);
      console.log(`${url} => status=${resp.status}, type=${resp.contentType}, disp=${resp.contentDisp}, size=${resp.size}`);
    } catch (e) {
      console.log(`${url} => ERROR: ${e.message}`);
    }
  }

  // Попробуем нажать на кнопку дискеты и посмотреть что появится
  console.log('\nTrying to click save button...');
  try {
    // Ищем первую иконку в toolbar документа
    const saveBtn = await page.$('.document-toolbar button:first-child, .doc-toolbar button:first-child, [class*="toolbar"] button:first-child');
    if (saveBtn) {
      await saveBtn.click();
      await new Promise(r => setTimeout(r, 1000));

      // Ищем появившийся dropdown с .doc
      const docLink = await page.evaluate(() => {
        const links = document.querySelectorAll('a');
        for (const a of links) {
          if (a.textContent.trim() === '.doc' || a.textContent.trim().includes('.doc')) {
            return { href: a.getAttribute('href'), text: a.textContent.trim(), onclick: a.getAttribute('onclick') || '' };
          }
        }
        return null;
      });
      console.log('.doc link after click:', JSON.stringify(docLink));
    } else {
      console.log('Save button not found by selector');
    }
  } catch (e) {
    console.log('Error clicking save:', e.message);
  }

  // Снимем скриншот для отладки
  await page.screenshot({ path: path.join(__dirname, 'debug-toolbar.png'), fullPage: false });
  console.log('Screenshot saved to debug-toolbar.png');

  await browser.close();
})();
