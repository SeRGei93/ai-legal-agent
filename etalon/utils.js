import * as cheerio from 'cheerio';
import fs from 'fs-extra';
import path from 'path';

/**
 * Утилиты для парсинга юридических документов
 */
export class DocumentParser {
  
  /**
   * Извлекает структурированную информацию из HTML документа
   */
  static parseDocumentStructure(html, regnum) {
    const $ = cheerio.load(html);
    const document = {
      regnum: regnum,
      title: '',
      date: '',
      sections: [],
      chapters: [],
      articles: [],
      metadata: {}
    };

    // Извлекаем заголовок документа
    const titleElement = $('h1, .document-title, .breadcrumb').first();
    if (titleElement.length) {
      document.title = titleElement.text().trim();
    }

    // Извлекаем дату принятия
    const dateMatch = html.match(/(\d{1,2}\.\d{1,2}\.\d{4})/);
    if (dateMatch) {
      document.date = dateMatch[1];
    }

    // Парсим структуру документа
    this.parseHierarchy($, document);
    
    return document;
  }

  /**
   * Парсит иерархическую структуру документа
   */
  static parseHierarchy($, document) {
    const userContent = $('#userContent');
    
    // Удаляем содержание/оглавление
    userContent.find('p.contenttext').remove();
    
    let currentSection = null;
    let currentChapter = null;
    let articleCounter = 0;

    // Проходим по всем элементам
    userContent.find('p, div, h1, h2, h3, h4, h5, h6').each((index, element) => {
      const $el = $(element);
      const text = $el.text().trim();
      
      if (!text) return;

      // Определяем тип элемента по классам и содержимому
      if ($el.hasClass('section') || text.match(/^РАЗДЕЛ\s+[IVX\d]+/i)) {
        currentSection = {
          id: `section_${document.sections.length + 1}`,
          title: text,
          chapters: [],
          articles: []
        };
        document.sections.push(currentSection);
        currentChapter = null;
      }
      else if ($el.hasClass('chapter') || text.match(/^ГЛАВА\s+[IVX\d]+/i)) {
        currentChapter = {
          id: `chapter_${document.chapters.length + 1}`,
          title: text,
          articles: []
        };
        document.chapters.push(currentChapter);
        
        if (currentSection) {
          currentSection.chapters.push(currentChapter);
        }
      }
      else if ($el.hasClass('article') || $el.hasClass('newncpi') || text.match(/^Статья\s+\d+/i)) {
        articleCounter++;
        const article = {
          id: `${document.regnum}_${articleCounter}`,
          number: this.extractArticleNumber(text),
          text: text,
          html: $el.html(),
          section: currentSection?.id,
          chapter: currentChapter?.id,
          hierarchy: this.buildHierarchyPath(currentSection, currentChapter)
        };
        
        document.articles.push(article);
        
        if (currentSection) {
          currentSection.articles.push(article);
        }
        if (currentChapter) {
          currentChapter.articles.push(article);
        }
      }
    });
  }

  /**
   * Извлекает номер статьи из текста
   */
  static extractArticleNumber(text) {
    const match = text.match(/^Статья\s+(\d+)/i);
    return match ? parseInt(match[1]) : null;
  }

  /**
   * Строит иерархический путь для статьи
   */
  static buildHierarchyPath(section, chapter) {
    const path = [];
    if (section) {
      path.push(`Раздел: ${section.title}`);
    }
    if (chapter) {
      path.push(`Глава: ${chapter.title}`);
    }
    return path.join(' → ');
  }

  /**
   * Создает чанк статьи в формате JSON
   */
  static createArticleChunk(article, document) {
    return {
      id: article.id,
      type: 'article',
      content: {
        number: article.number,
        text: article.text,
        hierarchy: article.hierarchy,
        section_id: article.section,
        chapter_id: article.chapter,
        document_name: document.title,
        document_date: document.date,
        regnum: document.regnum,
        url: `https://etalonline.by/document/?regnum=${document.regnum}#${article.id}`
      },
      metadata: {
        document_type: 'legal',
        language: 'ru',
        source: 'etalonline.by'
      }
    };
  }

  /**
   * Создает чанк документа в формате JSON
   */
  static createDocumentChunk(document) {
    return {
      id: `doc_${document.regnum}`,
      type: 'document',
      content: {
        regnum: document.regnum,
        title: document.title,
        date: document.date,
        sections_count: document.sections.length,
        chapters_count: document.chapters.length,
        articles_count: document.articles.length,
        url: `https://etalonline.by/document/?regnum=${document.regnum}`
      },
      metadata: {
        document_type: 'legal',
        language: 'ru',
        source: 'etalonline.by',
        structure: {
          sections: document.sections.map(s => ({ id: s.id, title: s.title })),
          chapters: document.chapters.map(c => ({ id: c.id, title: c.title }))
        }
      }
    };
  }

  /**
   * Сохраняет структурированные данные в JSON файл
   */
  static async saveStructuredData(document, outputPath) {
    const structuredData = {
      document: document,
      chunks: []
    };

    // Добавляем чанк документа
    structuredData.chunks.push(this.createDocumentChunk(document));

    // Добавляем чанки статей
    document.articles.forEach(article => {
      structuredData.chunks.push(this.createArticleChunk(article, document));
    });

    // Сохраняем в файл
    await fs.ensureDir(path.dirname(outputPath));
    await fs.writeJson(outputPath, structuredData, { spaces: 2 });

    console.log(`💾 Структурированные данные сохранены: ${outputPath}`);
    return outputPath;
  }

  /**
   * Извлекает метаданные из карточки документа
   */
  static parseCardMetadata(html) {
    const $ = cheerio.load(html);
    const metadata = {};

    // Извлекаем регистрационный номер
    const regnumMatch = html.match(/regnum=(\d+)/);
    if (regnumMatch) {
      metadata.regnum = regnumMatch[1];
    }

    // Извлекаем название из breadcrumb
    const breadcrumb = $('.breadcrumb').text().trim();
    if (breadcrumb) {
      metadata.title = breadcrumb;
    }

    // Извлекаем дату
    const dateMatch = html.match(/(\d{1,2}\.\d{1,2}\.\d{4})/);
    if (dateMatch) {
      metadata.date = dateMatch[1];
    }

    // Извлекаем тип документа
    const typeMatch = breadcrumb.match(/^(.+?)\s*-\s*(.+)$/);
    if (typeMatch) {
      metadata.type = typeMatch[1].trim();
      metadata.name = typeMatch[2].trim();
    }

    return metadata;
  }
}
