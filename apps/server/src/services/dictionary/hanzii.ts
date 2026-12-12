import * as cheerio from 'cheerio';
import type {
  DictionaryEntryItem,
  DictionaryLookupResponse,
  DictionaryReadingOption,
  DictionarySenseItem,
} from '@ass/shared';
import { lookupHanziiWithPlaywright } from './hanziiPlaywright.js';

const MDBG_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'vi-VN,vi;q=0.9,zh-CN;q=0.8,en;q=0.7',
};

function cleanZhText(input: string): string {
  return (input || '')
    .replace(/[\u200b\u00a0]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

export function buildHanziiUrl(word: string): string {
  return `https://hanzii.net/search/word/${encodeURIComponent(word.trim())}?hl=vi`;
}

export function buildMdbgUrl(word: string): string {
  return `https://www.mdbg.net/chinese/dictionary?page=worddict&wdrst=0&wdqb=${encodeURIComponent(word.trim())}`;
}

export function parseMdbgHtml(
  html: string,
  sourceUrl: string,
  fallbackWord: string,
): Omit<DictionaryLookupResponse, 'cached'> {
  const $ = cheerio.load(html);
  const hanziiUrl = buildHanziiUrl(fallbackWord);
  const rawItems: Array<{
    headword: string;
    pinyin: string;
    defs: string[];
    isExact: boolean;
  }> = [];

  $('table.wordresults tr.row').each((_, trEl) => {
    const $tr = $(trEl);
    const rawHanzi = cleanZhText($tr.find('.hanzi').first().text());
    const pinyin = cleanZhText($tr.find('.pinyin').first().text());
    const rawDefs = cleanZhText($tr.find('.defs').first().text());
    if (!rawHanzi || !rawDefs) return;

    const defs = rawDefs
      .split(/\s*\/\s*/)
      .map((d) => cleanZhText(d))
      .filter((d) => Boolean(d) && !/^CL:/i.test(d));
    if (defs.length === 0) return;

    const cleanQuery = fallbackWord.trim();
    const isExact =
      rawHanzi === cleanQuery ||
      rawHanzi.startsWith(cleanQuery) && rawHanzi.length === cleanQuery.length * 2;
    const headword = isExact ? cleanQuery : rawHanzi.slice(0, Math.min(rawHanzi.length, 16));

    rawItems.push({ headword, pinyin, defs, isExact });
  });

  const exactItems = rawItems.filter((it) => it.isExact);
  const chosen = exactItems.length > 0 ? exactItems : rawItems.slice(0, 5);

  const readings: DictionaryReadingOption[] = [];
  const entries: DictionaryEntryItem[] = [];

  chosen.forEach((item, idx) => {
    if (item.pinyin && !readings.some((r) => r.reading === item.pinyin)) {
      readings.push({
        id: `mdbg_rd_${idx}_${item.pinyin}`,
        headword: item.headword,
        pos: '',
        reading: item.pinyin,
        label: 'Pinyin',
        sourceUrl,
      });
    }

    const entryId = `mdbg_entry_${idx}`;
    const senses: DictionarySenseItem[] = item.defs.map((def, sIdx) => ({
      id: `${entryId}_s_${sIdx}`,
      definition: def,
      examples: [],
    }));

    entries.push({
      id: entryId,
      sourceId: 'mdbg',
      sourceName: 'MDBG (CC-CEDICT)',
      headword: item.headword,
      pos: '',
      reading: item.pinyin || undefined,
      blocks: [{ id: `${entryId}_blk_0`, senses }],
      sourceUrl,
    });
  });

  return {
    lang: 'zh',
    word: fallbackWord,
    primaryUrl: hanziiUrl,
    secondaryUrl: sourceUrl,
    readings,
    entries,
    ...(readings.length === 0
      ? { readingError: 'Chưa lấy được Pinyin — đang đồng bộ từ Hanzii.net...' }
      : {}),
    ...(entries.length === 0
      ? {
          entryError:
            'Đang chờ đồng bộ từ Hanzii.net (hoặc bấm Mở trang Hanzii gốc để đồng bộ qua Extension).',
        }
      : {}),
    oxford: { word: fallbackWord, sourceUrl: hanziiUrl, entries: [] },
    cambridge: { word: fallbackWord, sourceUrl: hanziiUrl, entries: [] },
  };
}

export async function lookupMdbgFallback(
  rawWord: string,
): Promise<Omit<DictionaryLookupResponse, 'cached'>> {
  const word = rawWord.trim();
  const hanziiUrl = buildHanziiUrl(word);
  const mdbgUrl = buildMdbgUrl(word);

  if (!word) {
    return {
      lang: 'zh',
      word,
      primaryUrl: hanziiUrl,
      secondaryUrl: mdbgUrl,
      readings: [],
      entries: [],
      entryError: 'Từ vựng trống.',
      oxford: { word, sourceUrl: hanziiUrl, entries: [] },
      cambridge: { word, sourceUrl: hanziiUrl, entries: [] },
    };
  }

  try {
    const res = await fetch(mdbgUrl, {
      headers: MDBG_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return {
        lang: 'zh',
        word,
        primaryUrl: hanziiUrl,
        secondaryUrl: mdbgUrl,
        readings: [],
        entries: [],
        entryError: `MDBG trả về mã ${res.status}. Đang đồng bộ từ Hanzii.net...`,
        oxford: { word, sourceUrl: hanziiUrl, entries: [] },
        cambridge: { word, sourceUrl: hanziiUrl, entries: [] },
      };
    }
    const html = await res.text();
    return parseMdbgHtml(html, res.url || mdbgUrl, word);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      lang: 'zh',
      word,
      primaryUrl: hanziiUrl,
      secondaryUrl: mdbgUrl,
      readings: [],
      entries: [],
      entryError: `Không thể kết nối MDBG (${message}). Hãy dùng Extension tự động đồng bộ Hanzii.net.`,
      oxford: { word, sourceUrl: hanziiUrl, entries: [] },
      cambridge: { word, sourceUrl: hanziiUrl, entries: [] },
    };
  }
}

export async function lookupHanzii(
  rawWord: string,
  options?: { refresh?: boolean },
): Promise<Omit<DictionaryLookupResponse, 'cached'>> {
  const word = rawWord.trim();
  const hanziiUrl = buildHanziiUrl(word);
  const mdbgUrl = buildMdbgUrl(word);

  if (!word) {
    return {
      lang: 'zh',
      word,
      primaryUrl: hanziiUrl,
      secondaryUrl: mdbgUrl,
      readings: [],
      entries: [],
      oxford: { word, sourceUrl: hanziiUrl, entries: [] },
      cambridge: { word, sourceUrl: hanziiUrl, entries: [] },
    };
  }

  // Primary: Playwright Headless Browser (uses system Edge/Chrome via playwright-core)
  try {
    const pwResult = await lookupHanziiWithPlaywright(word, options);
    if (pwResult.entries.length > 0) {
      return pwResult;
    }
  } catch (err) {
    console.warn(
      '[Hanzii Playwright] Fallback to Extension/MDBG:',
      err instanceof Error ? err.message : String(err),
    );
  }

  // Fallback: return empty shell so Studio triggers Chrome Extension background auto-sync
  return {
    lang: 'zh',
    word,
    primaryUrl: hanziiUrl,
    secondaryUrl: mdbgUrl,
    readings: [],
    entries: [],
    oxford: { word, sourceUrl: hanziiUrl, entries: [] },
    cambridge: { word, sourceUrl: hanziiUrl, entries: [] },
  };
}
