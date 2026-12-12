import type {
  CambridgeDictMode,
  FieldMapping,
  FieldVisibility,
  LanguageCode,
  LanguageProfile,
} from './index.js';

export interface LanguageFieldMeta {
  key: keyof FieldMapping;
  label: string;
  defaultAnkiField: string;
  placeholder: string;
  hint?: string;
  toggleable: boolean;
  defaultVisible: boolean;
}

export interface LanguageDefinition {
  code: LanguageCode;
  name: string;
  nativeName: string;
  shortLabel: string;
  subtitle: string;
  viewerTitle: string;
  viewerLoadingHint: string;
  primarySourceLabel: string;
  secondarySourceLabel?: string;
  fallbackLabel: string;
  readingBadgeLabel: string;
  supportsPosFormat: boolean;
  stripReadingSlashes: boolean;
  normalizePos: boolean;
  viewerFilterMode: 'pos' | 'source';
  accentTheme: 'indigo' | 'rose' | 'teal' | 'amber';
  defaultDeckPlaceholder: string;
  readingErrorHint: string;
  fallbackToastMessage: string;
  fields: LanguageFieldMeta[];
  defaultTtsInstructions: string;
  defaultGeminiPrompt: string;
  previewWord: string;
}

export const LANGUAGE_DEFINITIONS: Record<LanguageCode, LanguageDefinition> = {
  en: {
    code: 'en',
    name: 'Tiếng Anh',
    nativeName: 'English',
    shortLabel: 'EN',
    subtitle: 'Oxford IPA · Cambridge',
    viewerTitle: 'Cambridge Viewer',
    viewerLoadingHint: 'Đang lấy US IPA từ Oxford & định nghĩa từ Cambridge',
    primarySourceLabel: 'Cambridge',
    secondarySourceLabel: 'Oxford',
    fallbackLabel: 'Nguồn dự phòng (Free Dictionary)',
    readingBadgeLabel: 'US',
    supportsPosFormat: true,
    stripReadingSlashes: true,
    normalizePos: true,
    viewerFilterMode: 'pos',
    accentTheme: 'indigo',
    defaultDeckPlaceholder: 'VD: English::Vocabulary',
    readingErrorHint: 'Oxford bị chặn (403) · Mở Oxford để đồng bộ',
    fallbackToastMessage: 'Đã tải định nghĩa Anh-Anh từ Free Dictionary API.',
    defaultTtsInstructions:
      'Pronounce this single English vocabulary word clearly, naturally, and accurately in British English.',
    defaultGeminiPrompt:
      'Tạo câu ví dụ tiếng Anh cho từ vựng "{{word}}" kèm bản dịch tiếng Việt.',
    previewWord: 'resilient',
    fields: [
      {
        key: 'word',
        label: 'Từ vựng (Word)',
        defaultAnkiField: 'Word',
        placeholder: 'Nhập từ tiếng Anh...',
        toggleable: false,
        defaultVisible: true,
      },
      {
        key: 'ipa',
        label: 'Phiên âm (IPA)',
        defaultAnkiField: 'IPA',
        placeholder: 'rɪˈzɪljənt',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'partOfSpeech',
        label: 'Từ loại (POS)',
        defaultAnkiField: 'PartOfSpeech',
        placeholder: 'noun, verb, adjective...',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'definition',
        label: 'Định nghĩa (Definition)',
        defaultAnkiField: 'Definition',
        placeholder: 'Nhập Definition...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleEn',
        label: 'Ví dụ Tiếng Anh (Example EN)',
        defaultAnkiField: 'Example',
        placeholder: 'Nhập Example...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleVi',
        label: 'Ví dụ Tiếng Việt (Example VI)',
        defaultAnkiField: 'ExampleVI',
        placeholder: 'Nhập ExampleVI...',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'image',
        label: 'Hình ảnh (Image)',
        defaultAnkiField: 'Image',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'typeAnswer',
        label: 'Type Answer',
        defaultAnkiField: 'Type Answer',
        placeholder: 'Nhập Type Answer...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'pastForms',
        label: 'Past Simple and Past Participle',
        defaultAnkiField: 'Past Simple and Past Participle',
        placeholder: 'VD: went, gone',
        hint: 'Tự tra Oxford, phân cách bằng dấu ,',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'wordAudio',
        label: 'Âm thanh Từ vựng',
        defaultAnkiField: 'WordAudio',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleAudio',
        label: 'Âm thanh Câu ví dụ',
        defaultAnkiField: 'ExampleAudio',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
    ],
  },

  ja: {
    code: 'ja',
    name: 'Tiếng Nhật',
    nativeName: '日本語',
    shortLabel: 'JP',
    subtitle: 'Weblio.jp (国語辞典)',
    viewerTitle: 'Weblio Viewer',
    viewerLoadingHint: 'Đang lấy 読み方 & định nghĩa từ Weblio.jp',
    primarySourceLabel: 'Weblio',
    secondarySourceLabel: 'Jisho',
    fallbackLabel: 'Nguồn dự phòng (Jisho.org)',
    readingBadgeLabel: '読み方',
    supportsPosFormat: false,
    stripReadingSlashes: false,
    normalizePos: false,
    viewerFilterMode: 'source',
    accentTheme: 'rose',
    defaultDeckPlaceholder: 'VD: Japanese::Vocabulary',
    readingErrorHint: 'Weblio không trả 読み方 · Mở Weblio',
    fallbackToastMessage: 'Đã tải kết quả từ nguồn dự phòng Jisho.org.',
    defaultTtsInstructions:
      'Pronounce this single Japanese vocabulary word clearly and naturally in standard Tokyo Japanese.',
    defaultGeminiPrompt:
      'Tạo câu ví dụ tiếng Nhật cho từ vựng "{{word}}" kèm bản dịch tiếng Việt.',
    previewWord: '食べる',
    fields: [
      {
        key: 'word',
        label: 'Từ vựng (単語)',
        defaultAnkiField: 'Word',
        placeholder: 'Nhập từ tiếng Nhật (VD: 食べる, 台風)...',
        toggleable: false,
        defaultVisible: true,
      },
      {
        key: 'ipa',
        label: 'Cách đọc (読み方)',
        defaultAnkiField: 'Reading',
        placeholder: 'たべる / たいふう',
        hint: 'Tự tra 読み方 từ Weblio.jp',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'partOfSpeech',
        label: 'Từ loại (品詞)',
        defaultAnkiField: 'PartOfSpeech',
        placeholder: '名詞, 動詞, 形容詞...',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'definition',
        label: 'Định nghĩa (意味)',
        defaultAnkiField: 'Definition',
        placeholder: 'Nhập định nghĩa hoặc tick chọn từ Weblio...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleEn',
        label: 'Ví dụ Tiếng Nhật (例文)',
        defaultAnkiField: 'Example',
        placeholder: 'Nhập câu ví dụ tiếng Nhật...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleVi',
        label: 'Ví dụ Tiếng Việt (Example VI)',
        defaultAnkiField: 'ExampleVI',
        placeholder: 'Nhập bản dịch tiếng Việt...',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'image',
        label: 'Hình ảnh (Image)',
        defaultAnkiField: 'Image',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'typeAnswer',
        label: 'Type Answer',
        defaultAnkiField: 'Type Answer',
        placeholder: 'Nhập từ/cách đọc cần gõ đáp án...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'furigana',
        label: 'Furigana (ふりがな)',
        defaultAnkiField: 'Furigana',
        placeholder: 'VD: 食[た]べる',
        hint: 'Tự tạo dạng Kanji[読み] từ Weblio.jp',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'wordAudio',
        label: 'Âm thanh Từ vựng',
        defaultAnkiField: 'WordAudio',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleAudio',
        label: 'Âm thanh Câu ví dụ',
        defaultAnkiField: 'ExampleAudio',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
    ],
  },

  ko: {
    code: 'ko',
    name: 'Tiếng Hàn',
    nativeName: '한국어',
    shortLabel: 'KR',
    subtitle: 'Daum 사전 (국어 · 한-베)',
    viewerTitle: 'Daum Viewer',
    viewerLoadingHint: 'Đang lấy Hán tự & định nghĩa từ Daum (dic.daum.net)',
    primarySourceLabel: 'Daum',
    secondarySourceLabel: 'Daum 한-베',
    fallbackLabel: 'Nguồn dự phòng (Daum 한-영)',
    readingBadgeLabel: '발음',
    supportsPosFormat: false,
    stripReadingSlashes: false,
    normalizePos: false,
    viewerFilterMode: 'source',
    accentTheme: 'teal',
    defaultDeckPlaceholder: 'VD: Korean::Vocabulary',
    readingErrorHint: 'Daum không trả phát âm · Mở Daum',
    fallbackToastMessage: 'Đã tải kết quả từ nguồn dự phòng Daum 한-영.',
    defaultTtsInstructions:
      'Pronounce this single Korean vocabulary word clearly and naturally in standard Seoul Korean.',
    defaultGeminiPrompt:
      'Tạo câu ví dụ tiếng Hàn cho từ vựng "{{word}}" kèm bản dịch tiếng Việt.',
    previewWord: '학교',
    fields: [
      {
        key: 'word',
        label: 'Từ vựng (단어)',
        defaultAnkiField: 'Word',
        placeholder: 'Nhập từ tiếng Hàn (VD: 학교, 사과, 먹다)...',
        toggleable: false,
        defaultVisible: true,
      },
      {
        key: 'hanja',
        label: 'Hán tự (한자)',
        defaultAnkiField: 'Hanja',
        placeholder: 'VD: 學校, 感謝',
        hint: 'Tự động lấy Hán tự từ Daum nếu có',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'partOfSpeech',
        label: 'Từ loại (품사)',
        defaultAnkiField: 'PartOfSpeech',
        placeholder: '명사, 동사, 형용사...',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'definition',
        label: 'Định nghĩa (뜻)',
        defaultAnkiField: 'Definition',
        placeholder: 'Nhập định nghĩa hoặc tick chọn từ Daum...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleEn',
        label: 'Ví dụ Tiếng Hàn (예문)',
        defaultAnkiField: 'Example',
        placeholder: 'Nhập câu ví dụ tiếng Hàn...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleVi',
        label: 'Ví dụ Tiếng Việt (Example VI)',
        defaultAnkiField: 'ExampleVI',
        placeholder: 'Nhập bản dịch tiếng Việt...',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'image',
        label: 'Hình ảnh (Image)',
        defaultAnkiField: 'Image',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'typeAnswer',
        label: 'Type Answer',
        defaultAnkiField: 'Type Answer',
        placeholder: 'Nhập từ tiếng Hàn cần gõ đáp án...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'wordAudio',
        label: 'Âm thanh Từ vựng',
        defaultAnkiField: 'WordAudio',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleAudio',
        label: 'Âm thanh Câu ví dụ',
        defaultAnkiField: 'ExampleAudio',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
    ],
  },

  zh: {
    code: 'zh',
    name: 'Tiếng Trung',
    nativeName: '中文',
    shortLabel: 'ZH',
    subtitle: 'Hanzii.net (Trung - Việt)',
    viewerTitle: 'Hanzii Viewer',
    viewerLoadingHint: 'Đang lấy Pinyin & nghĩa tiếng Việt từ Hanzii.net',
    primarySourceLabel: 'Hanzii',
    secondarySourceLabel: 'MDBG',
    fallbackLabel: 'Nguồn dự phòng (MDBG CEDICT)',
    readingBadgeLabel: 'Pinyin',
    supportsPosFormat: false,
    stripReadingSlashes: false,
    normalizePos: false,
    viewerFilterMode: 'source',
    accentTheme: 'amber',
    defaultDeckPlaceholder: 'VD: Chinese::Vocabulary',
    readingErrorHint: 'Hanzii chưa trả Pinyin · Mở Hanzii',
    fallbackToastMessage: 'Đã tải Pinyin & nghĩa từ nguồn dự phòng MDBG (CC-CEDICT).',
    defaultTtsInstructions:
      'Pronounce this single Mandarin Chinese vocabulary word clearly and naturally in standard Putonghua.',
    defaultGeminiPrompt:
      'Tạo câu ví dụ tiếng Trung (giản thể) cho từ vựng "{{word}}" kèm bản dịch tiếng Việt.',
    previewWord: '学习',
    fields: [
      {
        key: 'word',
        label: 'Từ vựng (中文)',
        defaultAnkiField: 'Word',
        placeholder: 'Nhập từ tiếng Trung (VD: 学习, 你好, 苹果)...',
        toggleable: false,
        defaultVisible: true,
      },
      {
        key: 'ipa',
        label: 'Phiên âm (Pinyin)',
        defaultAnkiField: 'Pinyin',
        placeholder: 'xué xí',
        hint: 'Tự động tải Pinyin từ Hanzii.net',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'partOfSpeech',
        label: 'Từ loại (词性)',
        defaultAnkiField: 'PartOfSpeech',
        placeholder: 'Động từ, Danh từ, Tính từ...',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'definition',
        label: 'Định nghĩa (Definition)',
        defaultAnkiField: 'Definition',
        placeholder: 'Định nghĩa tiếng Trung (tự điền khi chọn từ Hanzii)...',
        hint: 'Tự động điền giải thích tiếng Trung từ Hanzii',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'wordVi',
        label: 'Từ vựng (Tiếng Việt)',
        defaultAnkiField: 'Từ vựng (Tiếng Việt)',
        placeholder: 'Nghĩa tiếng Việt (tự điền khi chọn từ Hanzii)...',
        hint: 'Tự động điền khi chọn nghĩa trong Hanzii Viewer',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'synonyms',
        label: 'Từ đồng nghĩa (近义词)',
        defaultAnkiField: 'Synonyms',
        placeholder: 'Tự động tải từ Hanzii...',
        hint: 'Tự động điền từ đồng nghĩa / cận nghĩa từ Hanzii (ẩn mặc định)',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'antonyms',
        label: 'Từ trái nghĩa (反义词)',
        defaultAnkiField: 'Antonyms',
        placeholder: 'Tự động tải từ Hanzii...',
        hint: 'Tự động điền từ trái nghĩa từ Hanzii (ẩn mặc định)',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'exampleEn',
        label: 'Ví dụ Tiếng Trung (例句)',
        defaultAnkiField: 'Example',
        placeholder: 'Nhập câu ví dụ tiếng Trung...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleVi',
        label: 'Ví dụ Tiếng Việt (Example VI)',
        defaultAnkiField: 'ExampleVI',
        placeholder: 'Nhập bản dịch tiếng Việt...',
        toggleable: true,
        defaultVisible: false,
      },
      {
        key: 'image',
        label: 'Hình ảnh (Image)',
        defaultAnkiField: 'Image',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'typeAnswer',
        label: 'Type Answer',
        defaultAnkiField: 'Type Answer',
        placeholder: 'Nhập từ tiếng Trung cần gõ đáp án...',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'wordAudio',
        label: 'Âm thanh Từ vựng',
        defaultAnkiField: 'WordAudio',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
      {
        key: 'exampleAudio',
        label: 'Âm thanh Câu ví dụ',
        defaultAnkiField: 'ExampleAudio',
        placeholder: '',
        toggleable: true,
        defaultVisible: true,
      },
    ],
  },
};

export const SUPPORTED_LANGUAGES: LanguageCode[] = ['en', 'ja', 'ko', 'zh'];

export function isSupportedLanguage(value: unknown): value is LanguageCode {
  return value === 'en' || value === 'ja' || value === 'ko' || value === 'zh';
}

export function getLanguageDefinition(code: LanguageCode): LanguageDefinition {
  return LANGUAGE_DEFINITIONS[code] ?? LANGUAGE_DEFINITIONS.en;
}

export function languageHasField(code: LanguageCode, key: keyof FieldMapping): boolean {
  return getLanguageDefinition(code).fields.some((f) => f.key === key);
}

export function buildCambridgeUrl(
  word: string,
  mode: CambridgeDictMode = 'english',
): string {
  const slug = word
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const dictPath = mode === 'learner-english' ? 'learner-english' : 'english';
  return `https://dictionary.cambridge.org/dictionary/${dictPath}/${encodeURIComponent(slug)}`;
}

export function getLanguagePrimaryUrl(
  code: LanguageCode,
  word: string,
  cambridgeMode: CambridgeDictMode = 'english',
): string {
  const clean = word.trim();
  if (code === 'ja') {
    return `https://www.weblio.jp/content/${encodeURIComponent(clean)}`;
  }
  if (code === 'ko') {
    return `https://dic.daum.net/search.do?q=${encodeURIComponent(clean)}&dic=kor`;
  }
  if (code === 'zh') {
    return `https://hanzii.net/search/word/${encodeURIComponent(clean)}?hl=vi`;
  }
  return buildCambridgeUrl(clean, cambridgeMode);
}

export function getLanguageSecondaryUrl(code: LanguageCode, word: string): string {
  const clean = word.trim();
  if (code === 'ja') {
    return `https://jisho.org/search/${encodeURIComponent(clean)}`;
  }
  if (code === 'ko') {
    return `https://dic.daum.net/search.do?q=${encodeURIComponent(clean)}&dic=vi`;
  }
  if (code === 'zh') {
    return `https://www.mdbg.net/chinese/dictionary?page=worddict&wdrst=0&wdqb=${encodeURIComponent(clean)}`;
  }
  return `https://www.oxfordlearnersdictionaries.com/search/american_english/?q=${encodeURIComponent(clean)}`;
}

export function createDefaultLanguageProfile(code: LanguageCode): LanguageProfile {
  const def = getLanguageDefinition(code);

  const fieldMapping: FieldMapping = {
    word: 'Word',
    partOfSpeech: 'PartOfSpeech',
    ipa: code === 'ja' ? 'Reading' : code === 'ko' ? 'Pronunciation' : code === 'zh' ? 'Pinyin' : 'IPA',
    typeAnswer: 'Type Answer',
    pastForms: 'Past Simple and Past Participle',
    furigana: 'Furigana',
    hanja: 'Hanja',
    wordVi: 'Từ vựng (Tiếng Việt)',
    synonyms: 'Synonyms',
    antonyms: 'Antonyms',
    definition: 'Definition',
    exampleEn: 'Example',
    exampleVi: 'ExampleVI',
    image: 'Image',
    wordAudio: 'WordAudio',
    exampleAudio: 'ExampleAudio',
  };

  const visibleFields: FieldVisibility = {
    partOfSpeech: false,
    ipa: code !== 'ko',
    typeAnswer: true,
    pastForms: false,
    furigana: false,
    hanja: false,
    wordVi: false,
    synonyms: false,
    antonyms: false,
    definition: true,
    exampleEn: true,
    exampleVi: false,
    image: true,
    wordAudio: true,
    exampleAudio: true,
  };

  for (const field of def.fields) {
    fieldMapping[field.key] = field.defaultAnkiField;
    if (field.toggleable) {
      visibleFields[field.key as keyof FieldVisibility] = field.defaultVisible;
    }
  }

  return {
    defaultDeck: '',
    defaultNoteType: '',
    posFormat: 'full',
    ...(code === 'en' ? { cambridgeMode: 'english' as const } : {}),
    fieldMapping,
    visibleFields,
    customFields: [],
    mappingPresets: [],
    activeMappingPresetId: '',
    ttsInstructions: def.defaultTtsInstructions,
    geminiPrompt: def.defaultGeminiPrompt,
  };
}

/**
 * Generates Anki-compatible ruby/furigana notation (e.g. `食べる` + `たべる` -> `食[た]べる`,
 * `台風` + `たいふう` -> `台風[たいふう]`). Returns empty string if word contains no Kanji.
 */
export function buildJapaneseFurigana(word: string, reading: string): string {
  const w = word.trim();
  const r = reading.trim();
  if (!w || !r || w === r) return '';
  // Require at least one CJK Kanji character
  if (!/[\u4e00-\u9faf\u3400-\u4dbf]/.test(w)) return '';

  // Strip matching trailing kana (okurigana) from both word and reading
  let wEnd = w.length;
  let rEnd = r.length;
  while (
    wEnd > 1 &&
    rEnd > 1 &&
    w[wEnd - 1] === r[rEnd - 1] &&
    /[\u3040-\u30ff]/.test(w[wEnd - 1])
  ) {
    wEnd--;
    rEnd--;
  }

  // Strip matching leading kana prefix (e.g. お願い -> お + 願[ねが]い)
  let wStart = 0;
  let rStart = 0;
  while (
    wStart < wEnd - 1 &&
    rStart < rEnd - 1 &&
    w[wStart] === r[rStart] &&
    /[\u3040-\u30ff]/.test(w[wStart])
  ) {
    wStart++;
    rStart++;
  }

  const prefix = w.slice(0, wStart);
  const kanjiCore = w.slice(wStart, wEnd);
  const suffix = w.slice(wEnd);
  const coreReading = r.slice(rStart, rEnd);

  if (!kanjiCore || !coreReading) return `${w}[${r}]`;
  return `${prefix}${kanjiCore}[${coreReading}]${suffix}`;
}

/**
 * Extracts pure Hanja (CJK ideographs) from Daum Dictionary notations such as
 * `[學校]`, `感謝--`, `沙果`, `[+圖書-館]`. Returns empty string for loanwords
 * or pure-Korean words without Hanja (e.g. `[computer]`).
 */
export function extractCleanHanja(raw: string): string {
  const text = (raw || '').trim();
  if (!text) return '';
  const hanjaChars = text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]+/g);
  if (!hanjaChars || hanjaChars.length === 0) return '';
  return hanjaChars.join('');
}

/**
 * Expands Daum Dictionary's abbreviated Korean pronunciation notation against the headword:
 * e.g. `학교` + `[-꾜]` -> `학꾜`, `한국어` + `[한:--]` -> `한:국어`, `먹다` + `[-따]` -> `먹따`.
 * Returns empty string for non-pronunciation metadata like `[學校]` or `[+圖書-館]`.
 */
export function expandKoreanPronunciation(headword: string, rawPron: string): string {
  const inner = (rawPron || '')
    .trim()
    .replace(/^\[+|\]+$/g, '')
    .trim();
  if (!inner) return '';
  // Reject morphology/etymology/conjugation notes (contain Hanja, Latin, +, _, {, <)
  if (/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaffA-Za-z+_{}<>]/.test(inner)) return '';
  // Must contain at least one Hangul syllable
  if (!/[\uac00-\ud7a3]/.test(inner)) return '';

  // Handle multiple pronunciations separated by '/' or ','
  const parts = inner
    .split(/[/,]/)
    .map((part) => part.trim())
    .filter(Boolean);

  const hwSyllables = Array.from(headword.replace(/\s+/g, '').replace(/[0-9¹²³⁴⁵⁶⁷⁸⁹⁰]+$/g, ''));

  const expanded = parts.map((part) => {
    if (!part.includes('-')) return part;
    let syllableIdx = 0;
    let out = '';
    for (const ch of Array.from(part)) {
      if (ch === ':') {
        out += ':';
        continue;
      }
      if (ch === '-') {
        out += hwSyllables[syllableIdx] ?? '-';
        syllableIdx += 1;
      } else {
        out += ch;
        if (/[\uac00-\ud7a3]/.test(ch)) {
          syllableIdx += 1;
        }
      }
    }
    return out;
  });

  return expanded.join(' / ');
}
