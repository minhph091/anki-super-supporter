import * as cheerio from 'cheerio';
import {
  expandKoreanPronunciation,
  extractCleanHanja,
  type DictionaryEntryItem,
  type DictionaryLookupResponse,
  type DictionaryReadingOption,
  type DictionarySenseGroup,
  type DictionarySenseItem,
} from '@ass/shared';

const DAUM_BASE_URL = 'https://dic.daum.net';

const DAUM_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ko-KR,ko;q=0.9,vi;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
};

function cleanKoText(input: string): string {
  return (input || '')
    .replace(/[\u200b\u00a0\ue000-\uf8ff]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

function stripTrailingSuperscript(raw: string): string {
  return cleanKoText(raw).replace(/[0-9¹²³⁴⁵⁶⁷⁸⁹⁰]+$/g, '').trim();
}

function buildDaumSearchUrl(word: string, dic: 'kor' | 'vi' | 'eng'): string {
  return `${DAUM_BASE_URL}/search.do?q=${encodeURIComponent(word)}&dic=${dic}`;
}

function resolveDaumHref(href: string | undefined, fallbackUrl: string): string {
  if (!href) return fallbackUrl;
  try {
    return new URL(href, DAUM_BASE_URL).href;
  } catch {
    return fallbackUrl;
  }
}

function extractMetaRefreshUrl(html: string, currentUrl: string): string | null {
  const match = html.match(
    /<meta[^>]+http-equiv=["']?Refresh["']?[^>]+content=["']?\d+;\s*URL=([^"'>\s]+)/i,
  );
  if (!match?.[1]) return null;
  try {
    return new URL(match[1], currentUrl).href;
  } catch {
    return null;
  }
}

async function fetchDaumHtml(
  url: string,
): Promise<{ ok: true; html: string; finalUrl: string } | { ok: false; status?: number; error: string }> {
  try {
    let response = await fetch(url, {
      headers: DAUM_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      return { ok: false, status: response.status, error: `Daum trả về mã ${response.status}` };
    }
    let html = await response.text();
    let finalUrl = response.url || url;

    const refreshUrl = extractMetaRefreshUrl(html, finalUrl);
    if (refreshUrl) {
      response = await fetch(refreshUrl, {
        headers: DAUM_HEADERS,
        redirect: 'follow',
        signal: AbortSignal.timeout(12000),
      });
      if (response.ok) {
        html = await response.text();
        finalUrl = response.url || refreshUrl;
      }
    }

    return { ok: true, html, finalUrl };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface ParseDaumOptions {
  dictLabel?: string;
  sourcePrefix?: string;
}

export function parseDaumHtml(
  html: string,
  sourceUrl: string,
  fallbackWord: string,
  options: ParseDaumOptions = {},
): Omit<DictionaryLookupResponse, 'cached'> {
  const $ = cheerio.load(html);
  const dictLabel = options.dictLabel || 'Daum 국어사전';
  const sourcePrefix = options.sourcePrefix || 'daum_kor';
  const entries: DictionaryEntryItem[] = [];
  const readings: DictionaryReadingOption[] = [];

  const addReadingOption = (
    headword: string,
    reading: string,
    hanja: string,
    idx: number,
    itemUrl: string,
  ) => {
    if (!reading) return;
    if (readings.some((r) => r.reading === reading && (r.autoFields?.hanja ?? '') === hanja)) {
      return;
    }
    readings.push({
      id: `${sourcePrefix}_rd_${idx}_${reading}`,
      headword,
      pos: '',
      reading,
      label: '발음',
      ...(hanja ? { autoFields: { hanja } } : {}),
      sourceUrl: itemUrl,
    });
  };

  let entryCounter = 0;

  // Case 1: Word detail page (/word/view.do)
  const $detailTop = $('.detail_top').first();
  if ($detailTop.length > 0 && $detailTop.find('.txt_cleanword').length > 0) {
    const rawHeadword = cleanKoText($detailTop.find('.txt_cleanword').first().text());
    const headword = stripTrailingSuperscript(rawHeadword) || fallbackWord;
    const rawHanja = cleanKoText($detailTop.find('.txt_hanja').first().text());
    const hanja = extractCleanHanja(rawHanja);

    let pron = '';
    $detailTop.find('.txt_pronounce').each((_, el) => {
      if (pron) return;
      const expanded = expandKoreanPronunciation(headword, $(el).text());
      if (expanded) pron = expanded;
    });

    if (pron) {
      addReadingOption(headword, pron, hanja, entryCounter, sourceUrl);
    }

    // Collect page-level example sentences (up to 3 concise examples)
    const pageExamples: string[] = [];
    $('.txt_ex').each((_, el) => {
      if (pageExamples.length >= 3) return;
      const ex = cleanKoText($(el).text());
      if (ex && ex.length <= 160 && !pageExamples.includes(ex)) {
        pageExamples.push(ex);
      }
    });

    // Check for multi-homonym subword blocks inside .cont_left .box_word (e.g. 먹다1, 먹다2)
    const subwordBoxes = $('.cont_left .box_word').filter((_, el) => {
      return $(el).find('.tit_subword').length > 0 && $(el).find('.list_mean li .txt_mean').length > 0;
    });

    if (subwordBoxes.length > 0) {
      subwordBoxes.each((_, boxEl) => {
        const $box = $(boxEl);
        const $subwordEl = $box.find('.txt_subword').first().clone();
        const supText = cleanKoText($subwordEl.find('sup').text());
        $subwordEl.find('sup').remove();
        const subHeadword = stripTrailingSuperscript($subwordEl.text()) || headword;
        const subHanja = extractCleanHanja($box.find('.txt_hanja, .sub_txt').first().text()) || hanja;

        const senses: DictionarySenseItem[] = [];
        $box.find('.list_mean > li').each((sIdx, liEl) => {
          const def = cleanKoText($(liEl).find('.txt_mean').first().text())
            .replace(/^\d+\.\s*/, '')
            .trim();
          if (!def) return;
          senses.push({
            id: `${sourcePrefix}_v_${entryCounter}_${sIdx}`,
            definition: def,
            examples: sIdx === 0 && entryCounter === 0 ? pageExamples : [],
          });
        });

        if (senses.length === 0) return;
        const entryId = `${sourcePrefix}_entry_${entryCounter++}`;
        const displayHeadword = supText ? `${subHeadword}${supText}` : subHeadword;
        const blocks: DictionarySenseGroup[] = [{ id: `${entryId}_blk_0`, senses }];
        entries.push({
          id: entryId,
          sourceId: 'daum',
          sourceName: dictLabel,
          headword: displayHeadword,
          pos: '',
          reading: pron || undefined,
          ...(subHanja ? { autoFields: { hanja: subHanja } } : {}),
          blocks,
          sourceUrl,
        });
      });
    }

    // Standard single-word detail page (.detail_top .list_mean)
    if (entries.length === 0) {
      const senses: DictionarySenseItem[] = [];
      $detailTop.find('.list_mean > li').each((sIdx, liEl) => {
        const def = cleanKoText($(liEl).find('.txt_mean').first().text())
          .replace(/^\d+\.\s*/, '')
          .trim();
        if (!def) return;
        senses.push({
          id: `${sourcePrefix}_v_${entryCounter}_${sIdx}`,
          definition: def,
          examples: sIdx === 0 ? pageExamples : [],
        });
      });

      if (senses.length > 0) {
        const entryId = `${sourcePrefix}_entry_${entryCounter++}`;
        entries.push({
          id: entryId,
          sourceId: 'daum',
          sourceName: dictLabel,
          headword,
          pos: '',
          reading: pron || undefined,
          ...(hanja ? { autoFields: { hanja } } : {}),
          blocks: [{ id: `${entryId}_blk_0`, senses }],
          sourceUrl,
        });
      }
    }
  } else {
    // Case 2: Search results page (/search.do)
    // Only scan the first .card_word (단어/숙어) so we don't mix reverse-meaning results from later cards
    const $firstCard = $('.card_word').first();
    const rawItems: Array<{
      baseHeadword: string;
      displayHeadword: string;
      hanja: string;
      pron: string;
      senses: string[];
      itemUrl: string;
    }> = [];

    $firstCard.find('.cleanword_type, .search_type').each((_, itemEl) => {
      const $item = $(itemEl);
      const $link = $item.find('a.txt_cleansch, a.txt_searchword').first();
      if ($link.length === 0) return;

      const $linkClone = $link.clone();
      const supText = cleanKoText($linkClone.find('sup').text());
      $linkClone.find('sup').remove();
      const baseHeadword = stripTrailingSuperscript($linkClone.text());
      if (!baseHeadword) return;

      const displayHeadword = supText ? `${baseHeadword}${supText}` : baseHeadword;
      const itemUrl = resolveDaumHref($link.attr('href'), sourceUrl);

      const rawSub = cleanKoText($item.find('.sub_txt, .txt_hanja').first().text());
      const hanja = extractCleanHanja(rawSub);

      let pron = '';
      $item.find('.txt_pronounce').each((__, pEl) => {
        if (pron) return;
        const expanded = expandKoreanPronunciation(baseHeadword, $(pEl).text());
        if (expanded) pron = expanded;
      });

      const senses: string[] = [];
      $item.find('.list_search > li').each((__, liEl) => {
        const def = cleanKoText($(liEl).find('.txt_search').first().text() || $(liEl).text())
          .replace(/^\d+\.\s*/, '')
          .trim();
        if (def && !senses.includes(def)) {
          senses.push(def);
        }
      });

      if (senses.length === 0) return;
      rawItems.push({ baseHeadword, displayHeadword, hanja, pron, senses, itemUrl });
    });

    const normalizedQuery = fallbackWord.trim().replace(/\s+/g, '');
    const queryHasHangul = /[\uac00-\ud7a3]/.test(normalizedQuery);
    const filteredItems = queryHasHangul
      ? rawItems.filter((it) => /[\uac00-\ud7a3]/.test(it.baseHeadword))
      : rawItems;
    const exactMatches = filteredItems.filter(
      (it) => it.baseHeadword.replace(/\s+/g, '') === normalizedQuery,
    );
    const chosenItems = exactMatches.length > 0 ? exactMatches : filteredItems.slice(0, 6);

    for (const item of chosenItems) {
      if (item.pron) {
        addReadingOption(item.baseHeadword, item.pron, item.hanja, entryCounter, item.itemUrl);
      }
      const entryId = `${sourcePrefix}_entry_${entryCounter++}`;
      const senses: DictionarySenseItem[] = item.senses.map((def, sIdx) => ({
        id: `${entryId}_s_${sIdx}`,
        definition: def,
        examples: [],
      }));

      entries.push({
        id: entryId,
        sourceId: 'daum',
        sourceName: dictLabel,
        headword: item.displayHeadword,
        pos: '',
        reading: item.pron || undefined,
        ...(item.hanja ? { autoFields: { hanja: item.hanja } } : {}),
        blocks: [{ id: `${entryId}_blk_0`, senses }],
        sourceUrl: item.itemUrl,
      });
    }
  }

  return {
    lang: 'ko',
    word: fallbackWord,
    primaryUrl: sourceUrl,
    secondaryUrl: buildDaumSearchUrl(fallbackWord, 'vi'),
    readings,
    entries,
    ...(readings.length === 0
      ? { readingError: 'Không có ghi chú phát âm đặc biệt trên Daum cho từ này.' }
      : {}),
    ...(entries.length === 0
      ? {
          entryError:
            'Không tìm thấy mục từ phù hợp trên Daum (dic.daum.net). Bạn có thể mở trang Daum gốc hoặc dùng nguồn dự phòng.',
        }
      : {}),
    oxford: { word: fallbackWord, sourceUrl, entries: [] },
    cambridge: { word: fallbackWord, sourceUrl, entries: [] },
  };
}

export async function lookupDaum(
  rawWord: string,
): Promise<Omit<DictionaryLookupResponse, 'cached'>> {
  const word = rawWord.trim();
  const korUrl = buildDaumSearchUrl(word, 'kor');
  const viUrl = buildDaumSearchUrl(word, 'vi');

  if (!word) {
    return {
      lang: 'ko',
      word,
      primaryUrl: korUrl,
      secondaryUrl: viUrl,
      readings: [],
      entries: [],
      entryError: 'Từ vựng trống.',
      oxford: { word, sourceUrl: korUrl, entries: [] },
      cambridge: { word, sourceUrl: korUrl, entries: [] },
    };
  }

  const korFetch = await fetchDaumHtml(korUrl);
  const viFetch = await fetchDaumHtml(viUrl);

  const korParsed = korFetch.ok
    ? parseDaumHtml(korFetch.html, korFetch.finalUrl, word, {
        dictLabel: 'Daum 국어사전',
        sourcePrefix: 'daum_kor',
      })
    : null;

  const viParsed = viFetch.ok
    ? parseDaumHtml(viFetch.html, viFetch.finalUrl, word, {
        dictLabel: 'Daum 한-베 사전',
        sourcePrefix: 'daum_vi',
      })
    : null;

  const entries: DictionaryEntryItem[] = [
    ...(korParsed?.entries ?? []),
    ...(viParsed?.entries ?? []),
  ];

  // Merge readings from kor (primary pronunciation source) and vi
  const readings: DictionaryReadingOption[] = [];
  const primaryHanja =
    korParsed?.entries[0]?.autoFields?.hanja ||
    (!korParsed?.entries.length ? viParsed?.entries[0]?.autoFields?.hanja : '') ||
    '';

  for (const r of [...(korParsed?.readings ?? []), ...(viParsed?.readings ?? [])]) {
    if (readings.some((x) => x.reading === r.reading && (x.autoFields?.hanja ?? '') === (r.autoFields?.hanja ?? ''))) {
      continue;
    }
    const hanja = r.autoFields?.hanja || primaryHanja;
    readings.push({
      ...r,
      ...(hanja ? { autoFields: { ...r.autoFields, hanja } } : {}),
    });
  }

  const primaryUrl = korFetch.ok ? korFetch.finalUrl : korUrl;
  const secondaryUrl = viFetch.ok ? viFetch.finalUrl : viUrl;

  if (!korFetch.ok && !viFetch.ok) {
    return {
      lang: 'ko',
      word,
      primaryUrl,
      secondaryUrl,
      readings: [],
      entries: [],
      entryError: `Không thể kết nối Daum Dictionary (${korFetch.error}).`,
      oxford: { word, sourceUrl: primaryUrl, entries: [] },
      cambridge: { word, sourceUrl: primaryUrl, entries: [] },
    };
  }

  return {
    lang: 'ko',
    word,
    primaryUrl,
    secondaryUrl,
    readings,
    entries,
    ...(readings.length === 0
      ? { readingError: 'Không có ghi chú phát âm đặc biệt trên Daum cho từ này.' }
      : {}),
    ...(entries.length === 0
      ? {
          entryError:
            'Không tìm thấy mục từ phù hợp trên Daum (dic.daum.net). Bạn có thể mở trang Daum gốc hoặc thử nguồn dự phòng Daum 한-영.',
        }
      : {}),
    oxford: { word, sourceUrl: primaryUrl, entries: [] },
    cambridge: { word, sourceUrl: primaryUrl, entries: [] },
  };
}

export async function lookupDaumFallback(
  rawWord: string,
): Promise<Omit<DictionaryLookupResponse, 'cached'>> {
  const word = rawWord.trim();
  const engUrl = buildDaumSearchUrl(word, 'eng');
  const korUrl = buildDaumSearchUrl(word, 'kor');

  if (!word) {
    return {
      lang: 'ko',
      word,
      primaryUrl: korUrl,
      secondaryUrl: engUrl,
      readings: [],
      entries: [],
      entryError: 'Từ vựng trống.',
      oxford: { word, sourceUrl: engUrl, entries: [] },
      cambridge: { word, sourceUrl: engUrl, entries: [] },
    };
  }

  const fetched = await fetchDaumHtml(engUrl);
  if (!fetched.ok) {
    return {
      lang: 'ko',
      word,
      primaryUrl: korUrl,
      secondaryUrl: engUrl,
      readings: [],
      entries: [],
      entryError: `Không thể kết nối Daum 한-영 (${fetched.error}).`,
      oxford: { word, sourceUrl: engUrl, entries: [] },
      cambridge: { word, sourceUrl: engUrl, entries: [] },
    };
  }

  const parsed = parseDaumHtml(fetched.html, fetched.finalUrl, word, {
    dictLabel: 'Daum 한-영 사전',
    sourcePrefix: 'daum_eng',
  });
  return {
    ...parsed,
    primaryUrl: korUrl,
    secondaryUrl: fetched.finalUrl,
  };
}
