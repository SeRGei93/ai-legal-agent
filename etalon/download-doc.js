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
  console.log('Logged in');

  // Скачиваем .doc
  const regnum = 'v19402875';
  const docUrl = `https://etalonline.by/document/?regnum=${regnum}&q_id=&generate=doc`;
  console.log(`Downloading: ${docUrl}`);

  // Настраиваем перехват скачивания
  const downloadPath = path.join(__dirname, 'downloads');
  await fs.ensureDir(downloadPath);

  // Используем CDP для настройки скачивания
  const client = await page.createCDPSession();
  await client.send('Page.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloadPath
  });

  // Переходим по ссылке скачивания
  await page.goto(docUrl, { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});

  // Ждём файл
  console.log('Waiting for download...');
  await new Promise(r => setTimeout(r, 5000));

  // Проверяем скачанный файл
  const files = await fs.readdir(downloadPath);
  console.log('Files in downloads:', files);

  if (files.length > 0) {
    for (const f of files) {
      const stat = await fs.stat(path.join(downloadPath, f));
      console.log(`  ${f}: ${stat.size} bytes`);
    }
  } else {
    // Может быть файл пришёл как response body
    console.log('No files downloaded, trying fetch...');

    const cookies = await page.cookies();
    const cookieString = cookies.map(c => `${c.name}=${c.value}`).join('; ');

    // Скачиваем через fetch в Node.js
    const resp = await fetch(docUrl, {
      headers: {
        'Cookie': cookieString,
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      }
    });

    console.log(`Fetch status: ${resp.status}`);
    console.log(`Content-Type: ${resp.headers.get('content-type')}`);
    console.log(`Content-Disposition: ${resp.headers.get('content-disposition')}`);
    console.log(`Content-Length: ${resp.headers.get('content-length')}`);

    const buffer = Buffer.from(await resp.arrayBuffer());
    console.log(`Body size: ${buffer.length} bytes`);

    // Проверяем первые байты
    const header = buffer.slice(0, 20).toString('hex');
    console.log(`First bytes (hex): ${header}`);

    // D0CF11E0 = OLE2 (doc), 504B0304 = ZIP (docx)
    if (header.startsWith('d0cf11e0')) {
      console.log('Detected: .doc (OLE2 format)');
      const outPath = path.join(downloadPath, `${regnum}.doc`);
      await fs.writeFile(outPath, buffer);
      console.log(`Saved: ${outPath}`);
    } else if (header.startsWith('504b0304')) {
      console.log('Detected: .docx (ZIP/OOXML format)');
      const outPath = path.join(downloadPath, `${regnum}.docx`);
      await fs.writeFile(outPath, buffer);
      console.log(`Saved: ${outPath}`);
    } else {
      // Может быть HTML с ошибкой
      const text = buffer.toString('utf8').substring(0, 500);
      console.log(`Body preview: ${text}`);
      const outPath = path.join(downloadPath, `${regnum}.bin`);
      await fs.writeFile(outPath, buffer);
      console.log(`Saved as binary: ${outPath}`);
    }
  }

  await browser.close();
})();
