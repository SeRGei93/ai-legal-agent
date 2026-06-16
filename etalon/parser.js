import puppeteer from 'puppeteer';
import fs from 'fs-extra';
import * as cheerio from 'cheerio';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Парсер для etalononline.by
 * Извлекает юридические документы и структурирует их согласно правилам
 */
class EtalonParser {
  constructor(options = {}) {
    this.browser = null;
    this.page = null;
    this.isAuthenticated = false;
    this.options = {
      headless: options.headless !== false, // по умолчанию headless
      timeout: options.timeout || 30000,
      userAgent: options.userAgent || 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      humanDelay: options.humanDelay || { min: 1000, max: 3000 }, // Задержки между действиями
      ...options
    };
  }

  /**
   * Имитация человеческого поведения - случайная задержка
   */
  async humanDelay() {
    const delay = Math.floor(Math.random() * (this.options.humanDelay.max - this.options.humanDelay.min + 1)) + this.options.humanDelay.min;
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  /**
   * Имитация человеческого поведения - случайное движение мыши
   */
  async humanMouseMove() {
    const viewport = await this.page.viewport();
    const x = Math.floor(Math.random() * viewport.width);
    const y = Math.floor(Math.random() * viewport.height);
    await this.page.mouse.move(x, y);
    await this.humanDelay();
  }

  /**
   * Имитация человеческого поведения - печать с паузами
   */
  async humanType(element, text) {
    await element.click();
    await this.humanDelay();
    
    for (const char of text) {
      await element.type(char);
      await new Promise(resolve => setTimeout(resolve, Math.random() * 100 + 50)); // 50-150ms между символами
    }
  }

  /**
   * Инициализация браузера
   */
  async init() {
    console.log('🚀 Инициализация браузера...');
    this.browser = await puppeteer.launch({
      headless: this.options.headless,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu',
        '--disable-software-rasterizer',
        '--disable-extensions'
      ],
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined
    });

    this.page = await this.browser.newPage();
    await this.page.setUserAgent(this.options.userAgent);
    await this.page.setViewport({ width: 1920, height: 1080 });
    
    // Устанавливаем таймауты
    this.page.setDefaultTimeout(this.options.timeout);
    this.page.setDefaultNavigationTimeout(this.options.timeout);

    console.log('✅ Браузер инициализирован');
  }

  /**
   * Авторизация на сайте etalononline.by
   */
  async authenticate(username, password) {
    if (!this.page) {
      throw new Error('Браузер не инициализирован. Вызовите init() сначала.');
    }

    console.log('🔐 Начинаем авторизацию...');
    
    try {
      // Переходим на страницу авторизации
      await this.page.goto('https://etalonline.by/private/user-info/', { 
        waitUntil: 'networkidle2' 
      });

      // Ждем появления формы авторизации
      await this.page.waitForSelector('form[name="form_auth"]', { 
        timeout: 10000 
      });

      console.log('📋 Форма авторизации найдена');

      // Ищем поле для логина (name="login")
      const loginSelector = await this.page.$('input[name="login"]');
      
      if (!loginSelector) {
        throw new Error('Не найдено поле для ввода логина (input[name="login"])');
      }

      // Имитируем человеческое поведение - движение мыши
      await this.humanMouseMove();
      
      // Очищаем поле и вводим логин
      await loginSelector.click({ clickCount: 3 }); // Выделяем весь текст
      await this.humanDelay();
      await this.humanType(loginSelector, username);
      console.log('📧 Логин введен');

      // Ищем поле для пароля (name="password")
      const passwordSelector = await this.page.$('input[name="password"]');
      
      if (!passwordSelector) {
        throw new Error('Не найдено поле для ввода пароля (input[name="password"])');
      }

      // Имитируем человеческое поведение
      await this.humanMouseMove();
      
      // Очищаем поле и вводим пароль
      await passwordSelector.click({ clickCount: 3 }); // Выделяем весь текст
      await this.humanDelay();
      await this.humanType(passwordSelector, password);
      console.log('🔑 Пароль введен');

      // Ищем кнопку входа (name="Login")
      const submitButton = await this.page.$('input[name="Login"]');
      
      if (!submitButton) {
        throw new Error('Не найдена кнопка входа (input[name="Login"])');
      }

      // Имитируем человеческое поведение перед нажатием кнопки
      await this.humanMouseMove();
      await this.humanDelay();
      
      // Нажимаем кнопку входа
      await submitButton.click();
      console.log('🔄 Отправляем форму авторизации...');

      // Ждем успешной авторизации - используем Promise.race для нескольких условий
      try {
        await Promise.race([
          // Вариант 1: Ждем навигации (если она происходит)
          this.page.waitForNavigation({ 
            waitUntil: 'networkidle2',
            timeout: 20000 
          }).catch(() => null),
          // Вариант 2: Ждем появления элементов авторизованного пользователя
          this.page.waitForSelector('.header-logout, a[href*="logout"], .user-menu, .profile', { 
            timeout: 20000 
          }).catch(() => null),
          // Вариант 3: Ждем исчезновения формы авторизации
          this.page.waitForFunction(
            () => !document.querySelector('form[name="form_auth"]'),
            { timeout: 20000 }
          ).catch(() => null),
          // Вариант 4: Ждем изменения URL (не содержит /login)
          this.page.waitForFunction(
            () => !window.location.href.includes('/login') && !window.location.href.includes('form_auth'),
            { timeout: 20000 }
          ).catch(() => null)
        ]);
      } catch (e) {
        // Игнорируем ошибки Promise.race, проверим вручную
      }

      // Небольшая задержка для завершения всех процессов
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Проверяем успешность авторизации
      const currentUrl = this.page.url();
      console.log('📍 Текущий URL:', currentUrl);

      // Проверяем, что мы не на странице логина
      if (currentUrl.includes('/login') || currentUrl.includes('form_auth')) {
        // Проверяем наличие элементов авторизованного пользователя
        const hasLogout = await this.page.$('.header-logout, a[href*="logout"], .user-menu, .profile');
        if (!hasLogout) {
          throw new Error('Авторизация не удалась - остались на странице логина');
        }
      }

      // Проверяем появление элемента .header-logout в хедере
      try {
        await this.page.waitForSelector('.header-logout', { 
          timeout: 5000 
        });
        console.log('✅ Авторизация успешна - найден элемент .header-logout');
      } catch (e) {
        // Дополнительная проверка - ищем другие элементы пользователя
        try {
          await this.page.waitForSelector('a[href*="logout"], .user-menu, .profile', { 
            timeout: 3000 
          });
          console.log('✅ Авторизация успешна - найдены альтернативные элементы пользователя');
        } catch (e2) {
          // Если не нашли элементы пользователя, но URL изменился, считаем авторизацию успешной
          if (!currentUrl.includes('/login') && !currentUrl.includes('form_auth')) {
            console.log('⚠️  Элементы пользователя не найдены, но URL изменился - авторизация вероятно успешна');
          } else {
            throw new Error('Не удалось подтвердить успешную авторизацию');
          }
        }
      }

      this.isAuthenticated = true;
      console.log('🎉 Авторизация завершена успешно!');
      
      return true;

    } catch (error) {
      console.error('❌ Ошибка авторизации:', error.message);
      
      // Делаем скриншот для отладки
      await this.page.screenshot({ 
        path: path.join(__dirname, 'debug-auth-error.png'),
        fullPage: true 
      });
      console.log('📸 Скриншот ошибки сохранен в debug-auth-error.png');
      
      throw error;
    }
  }

  /**
   * Проверка авторизации
   */
  async checkAuth() {
    if (!this.isAuthenticated) {
      return false;
    }

    try {
      // Переходим на страницу профиля для проверки
      await this.page.goto('https://etalonline.by/private/user-info/', { 
        waitUntil: 'networkidle2' 
      });

      const currentUrl = this.page.url();
      return !currentUrl.includes('/login');
    } catch (error) {
      console.error('Ошибка проверки авторизации:', error.message);
      return false;
    }
  }

  /**
   * Получение документа по URL через HTTP запрос
   */
  async getDocumentHtml(url) {
    if (!this.isAuthenticated) {
      throw new Error('Необходима авторизация. Вызовите authenticate() сначала.');
    }

    console.log(`📄 Получаем HTML документа: ${url}`);
    
    try {
      // Получаем cookies из браузера для авторизации
      const cookies = await this.page.cookies();
      const cookieString = cookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ');
      
      // Делаем HTTP запрос с cookies
      const response = await this.page.evaluate(async (url, cookieString) => {
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            'Cookie': cookieString,
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
            'Accept-Encoding': 'gzip, deflate, br',
            'Connection': 'keep-alive',
            'Upgrade-Insecure-Requests': '1'
          }
        });
        
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        return await response.text();
      }, url, cookieString);
      
      console.log(`✅ HTML получен, размер: ${response.length} символов`);
      return response;
      
    } catch (error) {
      console.error(`Ошибка получения HTML документа ${url}:`, error.message);
      throw error;
    }
  }

  /**
   * Парсинг карточки документа
   */
  parseDocumentCard(html) {
    const $ = cheerio.load(html);
    
    const card = {
      regnum: '',
      title: '',
      text: '',
      date: '',
      url: ''
    };

    // Извлекаем регистрационный номер
    const regnumMatch = html.match(/regnum=(\d+)/);
    if (regnumMatch) {
      card.regnum = regnumMatch[1];
    }

    // Извлекаем полное название из breadcrumb
    const breadcrumb = $('.breadcrumb').text().trim();
    if (breadcrumb) {
      card.title = breadcrumb;
    }

    // Извлекаем текст из #userContent .maintable
    const mainTable = $('#userContent .maintable');
    if (mainTable.length) {
      // Удаляем всё после "Междокументные связи"
      let text = mainTable.html();
      const interDocIndex = text.indexOf('Междокументные связи');
      if (interDocIndex !== -1) {
        text = text.substring(0, interDocIndex);
      }
      card.text = cheerio.load(text).text().trim();
    }

    return card;
  }

  /**
   * Парсинг основного документа
   */
  parseMainDocument(html) {
    const $ = cheerio.load(html);
    
    const document = {
      articles: [],
      sections: [],
      chapters: []
    };

    // Извлекаем полезный текст из #userContent
    const userContent = $('#userContent');
    
    // Удаляем содержание/оглавление
    userContent.find('p.contenttext').remove();
    
    // Разбиваем на статьи
    const articles = userContent.find('p.article, p.newncpi');
    
    articles.each((index, element) => {
      const $article = $(element);
      const articleText = $article.text().trim();
      
      if (articleText) {
        document.articles.push({
          id: `${document.regnum || 'unknown'}_${index + 1}`,
          text: articleText,
          html: $article.html()
        });
      }
    });

    return document;
  }

  /**
   * Парсинг списка документов со всех страниц (с пагинацией)
   */
  async parseDocumentListWithPagination(url) {
    if (!this.isAuthenticated) {
      throw new Error('Необходима авторизация. Вызовите authenticate() сначала.');
    }

    console.log(`📋 Парсим список документов со всеми страницами: ${url}`);
    
    try {
      // Получаем HTML страницы поиска через HTTP запрос
      const pageContent = await this.getDocumentHtml(url);
      
      // Парсим HTML с помощью cheerio
      const $ = cheerio.load(pageContent);
      
      // Извлекаем информацию о документах
      const documentLinks = [];
      
      $('.ui-table-row').each((index, row) => {
        const $row = $(row);
        
        // Ищем ссылку на документ
        const docLink = $row.find('a.docLink[href*="/document/"]');
        if (docLink.length === 0) return;
        
        // Извлекаем заголовок документа без содержимого тега i
        const title = docLink.html()
          .replace(/<i>.*?<\/i>/g, '') // Удаляем содержимое тега i
          .replace(/<[^>]*>/g, '') // Удаляем все HTML теги
          .trim();
        
        // Извлекаем regnum из data-regnum атрибута
        const regnumElement = $row.find('[data-regnum]');
        const regnum = regnumElement.length ? regnumElement.attr('data-regnum') : null;
        
        // Формируем полный URL
        const href = docLink.attr('href');
        const fullUrl = href.startsWith('http') ? href : `https://etalonline.by${href}`;
        
        documentLinks.push({
          url: fullUrl,
          title: title,
          regnum: regnum
        });
      });
      
      console.log(`📄 Найдено документов на странице: ${documentLinks.length}`);
      
      // Проверяем наличие пагинации
      const paginationPages = await this.getAllPaginationPages(url);
      
      if (paginationPages.length > 1) {
        console.log(`📄 Найдено страниц пагинации: ${paginationPages.length}`);
        
        // Обрабатываем остальные страницы
        for (let i = 1; i < paginationPages.length; i++) {
          const pageInfo = paginationPages[i];
          const pageUrl = pageInfo.url;
          console.log(`📄 Обрабатываем страницу ${i + 1}/${paginationPages.length}: ${pageUrl}`);
          
          try {
            const pageContent = await this.getDocumentHtml(pageUrl);
            const $ = cheerio.load(pageContent);
            
            $('.ui-table-row').each((index, row) => {
              const $row = $(row);
              
              // Ищем ссылку на документ
              const docLink = $row.find('a.docLink[href*="/document/"]');
              if (docLink.length === 0) return;
              
              // Извлекаем заголовок документа без содержимого тега i
              const title = docLink.html()
                .replace(/<i>.*?<\/i>/g, '') // Удаляем содержимое тега i
                .replace(/<[^>]*>/g, '') // Удаляем все HTML теги
                .trim();
              
              // Извлекаем regnum из data-regnum атрибута
              const regnumElement = $row.find('[data-regnum]');
              const regnum = regnumElement.length ? regnumElement.attr('data-regnum') : null;
              
              // Формируем полный URL
              const href = docLink.attr('href');
              const fullUrl = href.startsWith('http') ? href : `https://etalonline.by${href}`;
              
              documentLinks.push({
                url: fullUrl,
                title: title,
                regnum: regnum
              });
            });
            
            console.log(`📄 Найдено документов на странице ${i + 1}: ${$('.ui-table-row').length}`);
            
            // Задержка между страницами
            await new Promise(resolve => setTimeout(resolve, 1000));
            
          } catch (error) {
            console.error(`❌ Ошибка обработки страницы ${i + 1}:`, error.message);
          }
        }
      }
      
      console.log(`📄 Всего найдено документов: ${documentLinks.length}`);
      
      return documentLinks;
      
    } catch (error) {
      console.error(`Ошибка парсинга списка документов ${url}:`, error.message);
      throw error;
    }
  }

  /**
   * Парсинг списка документов со страницы поиска
   */
  async parseDocumentList(url) {
    if (!this.isAuthenticated) {
      throw new Error('Необходима авторизация. Вызовите authenticate() сначала.');
    }

    console.log(`📋 Парсим список документов: ${url}`);
    
    try {
      // Получаем HTML страницы поиска через HTTP запрос
      const pageContent = await this.getDocumentHtml(url);
      
      // Парсим HTML с помощью cheerio
      const $ = cheerio.load(pageContent);
      
      // Извлекаем информацию о документах
      const documentLinks = [];
      
      $('.ui-table-row').each((index, row) => {
        const $row = $(row);
        
        // Ищем ссылку на документ
        const docLink = $row.find('a.docLink[href*="/document/"]');
        if (docLink.length === 0) return;
        
        // Извлекаем заголовок документа без содержимого тега i
        const title = docLink.html()
          .replace(/<i>.*?<\/i>/g, '') // Удаляем содержимое тега i
          .replace(/<[^>]*>/g, '') // Удаляем все HTML теги
          .trim();
        
        // Извлекаем regnum из data-regnum атрибута
        const regnumElement = $row.find('[data-regnum]');
        const regnum = regnumElement.length ? regnumElement.attr('data-regnum') : null;
        
        // Формируем полный URL
        const href = docLink.attr('href');
        const fullUrl = href.startsWith('http') ? href : `https://etalonline.by${href}`;
        
        documentLinks.push({
          url: fullUrl,
          title: title,
          regnum: regnum
        });
      });
      
      console.log(`📄 Найдено документов на странице: ${documentLinks.length}`);
      
      return documentLinks;
      
    } catch (error) {
      console.error(`Ошибка парсинга списка документов ${url}:`, error.message);
      throw error;
    }
  }

  /**
   * Получение всех страниц пагинации
   */
  async getAllPaginationPages(baseUrl) {
    if (!this.isAuthenticated) {
      throw new Error('Необходима авторизация. Вызовите authenticate() сначала.');
    }

    console.log(`📄 Получаем все страницы пагинации для: ${baseUrl}`);
    
    try {
      await this.page.goto(baseUrl, { waitUntil: 'networkidle2' });
      
      // Ждем загрузки пагинации (пробуем разные селекторы)
      let paginationSelector = null;
      const possibleSelectors = ['.pagination', '.pagination-list', '.pagination-row'];
      
      for (const selector of possibleSelectors) {
        try {
          await this.page.waitForSelector(selector, { timeout: 3000 });
          paginationSelector = selector;
          break;
        } catch (e) {
          // Продолжаем поиск
        }
      }
      
      if (!paginationSelector) {
        console.log('⚠️  Пагинация не найдена');
        return [{ url: baseUrl, page: 1 }];
      }
      
      // Извлекаем все ссылки пагинации
      const paginationLinks = await this.page.$$eval('.pagination-list a, .pagination a', links => 
        links.map(link => {
          const text = link.textContent.trim();
          const pageNum = parseInt(text);
          
          if (isNaN(pageNum) || pageNum <= 0) return null;
          
          const href = link.getAttribute('href');
          const fullUrl = href.startsWith('http') ? href : `https://etalonline.by${href}`;
          
          return {
            url: fullUrl,
            page: pageNum
          };
        }).filter(item => item !== null)
      );
      
      // Удаляем дубликаты и сортируем по номеру страницы
      const uniquePages = paginationLinks.reduce((acc, current) => {
        const existing = acc.find(item => item.page === current.page);
        if (!existing) {
          acc.push(current);
        }
        return acc;
      }, []);
      
      uniquePages.sort((a, b) => a.page - b.page);
      
      console.log(`📄 Найдено страниц пагинации: ${uniquePages.length}`);
      
      return uniquePages;
      
    } catch (error) {
      console.error(`Ошибка получения пагинации для ${baseUrl}:`, error.message);
      // Возвращаем хотя бы первую страницу
      return [{ url: baseUrl, page: 1 }];
    }
  }

  /**
   * Парсинг всех документов с категории (все страницы пагинации)
   */
  async parseAllDocumentsFromCategory(categoryUrl) {
    if (!this.isAuthenticated) {
      throw new Error('Необходима авторизация. Вызовите authenticate() сначала.');
    }

    console.log(`🚀 Начинаем парсинг всех документов категории: ${categoryUrl}`);
    
    try {
      // Получаем все страницы пагинации
      const paginationPages = await this.getAllPaginationPages(categoryUrl);
      
      if (paginationPages.length === 0) {
        console.log('⚠️  Пагинация не найдена, парсим только первую страницу');
        paginationPages.push({ url: categoryUrl, page: 1 });
      }
      
      const allDocuments = [];
      
      // Парсим каждую страницу
      for (const pageInfo of paginationPages) {
        console.log(`📄 Парсим страницу ${pageInfo.page}...`);
        
        try {
          const documents = await this.parseDocumentList(pageInfo.url);
          allDocuments.push(...documents);
          
          console.log(`✅ Страница ${pageInfo.page}: найдено ${documents.length} документов`);
          
          // Небольшая пауза между страницами
          await this.page.waitForTimeout(1000);
          
        } catch (error) {
          console.error(`❌ Ошибка парсинга страницы ${pageInfo.page}:`, error.message);
          continue;
        }
      }
      
      console.log(`🎉 Всего найдено документов: ${allDocuments.length}`);
      return allDocuments;
      
    } catch (error) {
      console.error(`Ошибка парсинга категории ${categoryUrl}:`, error.message);
      throw error;
    }
  }

  /**
   * Проверка, существует ли уже документ
   */
  async isDocumentExists(documentInfo) {
    // Создаем безопасное имя папки из названия документа (точно так же как в saveDocumentInFolder)
    const safeName = documentInfo.title
      .replace(/[<>:"/\\|?*]/g, '_') // Заменяем недопустимые символы
      .replace(/\s+/g, '_') // Заменяем пробелы на подчеркивания
      .replace(/\.$/, '') // Убираем точку в конце
      .substring(0, 100); // Ограничиваем длину

    const folderName = `${documentInfo.regnum || 'unknown'}_${safeName}`;
    const documentsPath = process.env.DOCUMENTS_PATH || path.join(__dirname, 'documents');
    const folderPath = path.join(documentsPath, folderName);

    // Проверяем наличие .docx или .doc или index.html
    const docxExists = await fs.pathExists(path.join(folderPath, 'document.docx'));
    const docExists = await fs.pathExists(path.join(folderPath, 'document.doc'));
    const htmlExists = await fs.pathExists(path.join(folderPath, 'index.html'));

    return docxExists || docExists || htmlExists;
  }

  /**
   * Скачивание .docx файла документа
   */
  async downloadDocx(regnum) {
    if (!this.isAuthenticated) {
      throw new Error('Необходима авторизация. Вызовите authenticate() сначала.');
    }

    const docUrl = `https://etalonline.by/document/?regnum=${regnum}&q_id=&generate=doc`;
    console.log(`📥 Скачиваем .docx: ${docUrl}`);

    const cookies = await this.page.cookies();
    const cookieString = cookies.map(c => `${c.name}=${c.value}`).join('; ');

    const resp = await fetch(docUrl, {
      headers: {
        'Cookie': cookieString,
        'User-Agent': this.options.userAgent,
      }
    });

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
    }

    const buffer = Buffer.from(await resp.arrayBuffer());
    const header = buffer.slice(0, 4).toString('hex');

    // D0CF11E0 = OLE2 (.doc), 504B0304 = ZIP (.docx)
    let ext = 'docx';
    if (header.startsWith('d0cf11e0')) {
      ext = 'doc';
    } else if (!header.startsWith('504b0304')) {
      // Может быть HTML с ошибкой
      const preview = buffer.toString('utf8').substring(0, 200);
      if (preview.includes('<html') || preview.includes('<!DOCTYPE')) {
        throw new Error(`Получен HTML вместо документа: ${preview.substring(0, 100)}`);
      }
      ext = 'bin';
    }

    console.log(`✅ Скачано ${buffer.length} байт, формат: .${ext}`);
    return { buffer, ext };
  }

  /**
   * Сохранение документа в папку с именем документа.
   * Скачивает .docx (основной формат) + metadata.json.
   */
  async saveDocumentInFolder(documentInfo, content) {
    // Создаем безопасное имя папки из названия документа
    const safeName = documentInfo.title
      .replace(/[<>:"/\\|?*]/g, '_') // Заменяем недопустимые символы
      .replace(/\s+/g, '_') // Заменяем пробелы на подчеркивания
      .replace(/\.$/, '') // Убираем точку в конце
      .substring(0, 100); // Ограничиваем длину

    const folderName = `${documentInfo.regnum || 'unknown'}_${safeName}`;
    const documentsPath = process.env.DOCUMENTS_PATH || path.join(__dirname, 'documents');
    const folderPath = path.join(documentsPath, folderName);

    // Создаем папку
    await fs.ensureDir(folderPath);

    // Скачиваем .docx
    if (documentInfo.regnum) {
      try {
        const { buffer, ext } = await this.downloadDocx(documentInfo.regnum);
        const docPath = path.join(folderPath, `document.${ext}`);
        await fs.writeFile(docPath, buffer);
        console.log(`📄 Документ сохранен: ${docPath}`);
      } catch (error) {
        console.error(`⚠️  Ошибка скачивания .docx, сохраняем HTML: ${error.message}`);
        // Fallback: сохраняем HTML
        await fs.writeFile(path.join(folderPath, 'index.html'), content, 'utf8');
      }
    } else {
      // Нет regnum — сохраняем HTML
      await fs.writeFile(path.join(folderPath, 'index.html'), content, 'utf8');
    }

    // Сохраняем метаданные документа
    const metadata = {
      regnum: documentInfo.regnum,
      title: documentInfo.title,
      url: documentInfo.url,
      parsed_at: new Date().toISOString(),
      folder_name: folderName
    };

    const metadataPath = path.join(folderPath, 'metadata.json');
    await fs.writeJson(metadataPath, metadata, { spaces: 2 });

    console.log(`💾 Документ сохранен в папку: ${folderPath}`);
    return folderPath;
  }

  /**
   * Скачивает документ напрямую: .docx + metadata.json.
   * Один HTTP запрос вместо трёх (HTML + card + docx).
   */
  async saveDocumentDirect(documentInfo) {
    const safeName = documentInfo.title
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/\.$/, '')
      .substring(0, 100);

    const folderName = `${documentInfo.regnum || 'unknown'}_${safeName}`;
    const documentsPath = process.env.DOCUMENTS_PATH || path.join(__dirname, 'documents');
    const folderPath = path.join(documentsPath, folderName);

    await fs.ensureDir(folderPath);

    // Скачиваем .docx
    if (documentInfo.regnum) {
      const { buffer, ext } = await this.downloadDocx(documentInfo.regnum);
      const docPath = path.join(folderPath, `document.${ext}`);
      await fs.writeFile(docPath, buffer);
    } else {
      throw new Error('regnum отсутствует, невозможно скачать .docx');
    }

    // metadata.json
    const metadata = {
      title: documentInfo.title,
      url: documentInfo.url,
      parsed_at: new Date().toISOString(),
      folder_name: folderName,
    };
    await fs.writeJson(path.join(folderPath, 'metadata.json'), metadata, { spaces: 2 });

    console.log(`OK: ${documentInfo.title.substring(0, 60)}`);
    return folderPath;
  }

  /**
   * Сохранение документа в файл (старый метод для совместимости)
   */
  async saveDocument(regnum, content, type = 'main') {
    const filename = `${regnum}_${type}.html`;
    const filepath = path.join(__dirname, 'documents', filename);
    
    await fs.ensureDir(path.dirname(filepath));
    await fs.writeFile(filepath, content, 'utf8');
    
    console.log(`💾 Документ сохранен: ${filepath}`);
    return filepath;
  }

  /**
   * Закрытие браузера
   */
  async close() {
    if (this.browser) {
      await this.browser.close();
      console.log('🔒 Браузер закрыт');
    }
  }
}

export default EtalonParser;
