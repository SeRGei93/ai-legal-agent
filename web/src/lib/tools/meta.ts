/**
 * Метаданные инструментов агента для страницы /admin/tools.
 *
 * Описания (`defaultDescription`) — дефолты/фолбэк; реальные значения берутся
 * из таблицы settings (ключи `settingKey`) и редактируются в админке.
 * Параметры (`params`) и формат вывода (`output`) — статическая документация,
 * соответствует `src/mastra/tools/index.ts` и `src/mastra/search/structure.ts`.
 *
 * Модуль без серверных импортов — безопасно импортировать и в клиентский код.
 */

export const DEFAULT_TOOL_SEARCH_DESCRIPTION =
  "Ищет релевантные статьи и нормы законодательства Республики Беларусь по юридическому запросу. " +
  "Используй для поиска конкретных норм перед ответом. Возвращает список фрагментов с текстом и ссылками на статьи. " +
  "Один поисковый запрос за вызов. Можно ограничить области права через параметр domains.";

export const DEFAULT_TOOL_STRUCTURE_DESCRIPTION =
  "Возвращает оглавление (структуру разделов, глав и статей) нормативного документа по его числовому id (documentId из результатов поиска). " +
  "Используй, когда нужно понять структуру конкретного документа или найти нужную статью по номеру.";

export const DEFAULT_TOOL_TEXT_DESCRIPTION =
  "Возвращает полный исходный текст нормативного документа (шапка, оглавление и все статьи) по его числовому id (documentId из результатов поиска). " +
  "По умолчанию — действующая редакция; для прошлой/будущей редакции передай versionId (из get_version_history). " +
  "Используй, когда нужен дословный текст всего документа или его контекст целиком.";

export const DEFAULT_TOOL_VERSION_HISTORY_DESCRIPTION =
  "Возвращает историю редакций закона по его числовому id (documentId): все редакции со статусом " +
  "(действует / вступает в силу позже / утратила силу), датами действия и ссылками. " +
  "Используй ТОЛЬКО когда пользователь явно спрашивает про прошлые/будущие редакции или историю изменений нормы.";

/** Ключи настроек с описаниями инструментов (зеркалят SettingKey.*). */
export type ToolSettingKey =
  | "tool_search_description"
  | "tool_structure_description"
  | "tool_text_description"
  | "tool_version_history_description";

export interface ToolParam {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

export interface ToolField {
  name: string;
  type: string;
  description: string;
}

export interface ToolMeta {
  /** id инструмента — как его видит модель. */
  id: string;
  /** Ключ настройки с описанием (редактируется в БД). */
  settingKey: ToolSettingKey;
  /** Человекочитаемое название. */
  title: string;
  /** Дефолтное описание (фолбэк, если в БД пусто). */
  defaultDescription: string;
  /** Входные параметры (inputSchema). */
  params: ToolParam[];
  /** Формат возвращаемых данных. */
  output: { summary: string; fields: ToolField[] };
}

export const TOOLS_META: ToolMeta[] = [
  {
    id: "search_legal_documents",
    settingKey: "tool_search_description",
    title: "Поиск по законодательству",
    defaultDescription: DEFAULT_TOOL_SEARCH_DESCRIPTION,
    params: [
      {
        name: "query",
        type: "string",
        required: true,
        description: "Юридический поисковый запрос на русском (один запрос за вызов).",
      },
      {
        name: "domains",
        type: "string",
        required: false,
        description:
          "Слаги областей права через запятую, напр. 'family,civil'. Пусто — поиск по всем областям.",
      },
      {
        name: "scope",
        type: "string",
        required: false,
        description:
          "Область поиска по редакциям: 'current' (деф., действующие нормы), 'upcoming' (будущие редакции), 'historical' (утратившие силу). Меняй только по явному запросу про будущее/историю.",
      },
    ],
    output: {
      summary:
        "Объект со счётчиком и массивом найденных фрагментов (гибридный dense+FTS+RRF поиск, по умолчанию только действующие редакции).",
      fields: [
        { name: "count", type: "number", description: "Количество найденных фрагментов." },
        { name: "results[]", type: "object[]", description: "Список релевантных фрагментов." },
        {
          name: "results[].documentId",
          type: "number",
          description: "Числовой id документа (передаётся в document_structure / get_document_text).",
        },
        {
          name: "results[].documentName",
          type: "string",
          description: "Название нормативного документа.",
        },
        {
          name: "results[].headingPath",
          type: "string | null",
          description: "Путь по структуре: раздел → глава.",
        },
        {
          name: "results[].articleNumber",
          type: "string | null",
          description: "Номер статьи (если определён).",
        },
        {
          name: "results[].url",
          type: "string",
          description: "Внутренняя ссылка на просмотрщик, напр. /documents/4#c12.",
        },
        {
          name: "results[].text",
          type: "string",
          description: "Текст фрагмента (для дословного цитирования).",
        },
        {
          name: "results[].hasUpcomingVersion",
          type: "boolean",
          description: "У закона есть будущая редакция (предупреди пользователя о грядущих изменениях).",
        },
        {
          name: "results[].upcomingFrom",
          type: "string | null",
          description: "Дата вступления будущей редакции в силу (ISO).",
        },
      ],
    },
  },
  {
    id: "document_structure",
    settingKey: "tool_structure_description",
    title: "Структура документа",
    defaultDescription: DEFAULT_TOOL_STRUCTURE_DESCRIPTION,
    params: [
      {
        name: "documentId",
        type: "number",
        required: true,
        description: "Числовой id документа (поле documentId из результатов поиска).",
      },
      {
        name: "versionId",
        type: "number",
        required: false,
        description: "id конкретной редакции (из get_version_history). Пусто — действующая редакция.",
      },
    ],
    output: {
      summary: "Оглавление документа: список заголовков (статьи/главы) со ссылками-якорями.",
      fields: [
        { name: "found", type: "boolean", description: "Найден ли документ." },
        { name: "documentId", type: "number", description: "Числовой id документа." },
        { name: "name", type: "string", description: "Название документа." },
        { name: "items[]", type: "object[]", description: "Элементы оглавления." },
        {
          name: "items[].chunkIndex",
          type: "number",
          description: "Индекс чанка (якорь #c{n}).",
        },
        { name: "items[].articleNumber", type: "string | null", description: "Номер статьи." },
        {
          name: "items[].title",
          type: "string",
          description: "Заголовок (название статьи/главы).",
        },
        { name: "items[].headingPath", type: "string | null", description: "Путь по структуре." },
        { name: "items[].url", type: "string", description: "Ссылка-якорь /documents/{id}#c{n}." },
        {
          name: "message",
          type: "string",
          description: "Сообщение, если документ не найден (found=false).",
        },
      ],
    },
  },
  {
    id: "get_document_text",
    settingKey: "tool_text_description",
    title: "Полный текст документа",
    defaultDescription: DEFAULT_TOOL_TEXT_DESCRIPTION,
    params: [
      {
        name: "documentId",
        type: "number",
        required: true,
        description: "Числовой id документа (поле documentId из результатов поиска).",
      },
      {
        name: "versionId",
        type: "number",
        required: false,
        description: "id конкретной редакции (из get_version_history). Пусто — действующая редакция.",
      },
    ],
    output: {
      summary: "Полный нормализованный текст редакции документа (шапка + оглавление + все статьи).",
      fields: [
        { name: "found", type: "boolean", description: "Найден ли документ." },
        { name: "documentId", type: "number", description: "Числовой id документа." },
        { name: "name", type: "string", description: "Название документа." },
        { name: "versionId", type: "number", description: "id редакции, текст которой возвращён." },
        { name: "versionLabel", type: "string", description: "Название редакции." },
        {
          name: "status",
          type: "string",
          description: "Статус редакции: current | upcoming | past.",
        },
        { name: "fullText", type: "string", description: "Весь текст редакции в markdown." },
        {
          name: "message",
          type: "string",
          description: "Сообщение, если документ не найден (found=false).",
        },
      ],
    },
  },
  {
    id: "get_version_history",
    settingKey: "tool_version_history_description",
    title: "История редакций",
    defaultDescription: DEFAULT_TOOL_VERSION_HISTORY_DESCRIPTION,
    params: [
      {
        name: "documentId",
        type: "number",
        required: true,
        description: "Числовой id документа (поле documentId из результатов поиска).",
      },
    ],
    output: {
      summary: "Список всех редакций закона со статусами, датами действия и ссылками.",
      fields: [
        { name: "found", type: "boolean", description: "Найден ли документ." },
        { name: "documentId", type: "number", description: "Числовой id документа." },
        { name: "name", type: "string", description: "Название документа." },
        { name: "repealed", type: "boolean", description: "Закон отменён целиком." },
        { name: "versions[]", type: "object[]", description: "Редакции закона." },
        { name: "versions[].versionId", type: "number", description: "id редакции." },
        { name: "versions[].versionLabel", type: "string", description: "Название редакции." },
        {
          name: "versions[].status",
          type: "string",
          description: "current (действует) | upcoming (вступит позже) | past (утратила силу).",
        },
        { name: "versions[].inForceFrom", type: "string | null", description: "Дата вступления в силу (ISO)." },
        { name: "versions[].inForceTo", type: "string | null", description: "Дата утраты силы (ISO)." },
        { name: "versions[].url", type: "string", description: "Ссылка на редакцию в просмотрщике." },
      ],
    },
  },
];
