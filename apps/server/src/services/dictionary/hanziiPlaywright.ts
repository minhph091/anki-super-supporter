import fs from 'node:fs';
import { chromium, type Browser, type BrowserContext } from 'playwright-core';
import type {
  DictionaryEntryItem,
  DictionaryImageItem,
  DictionaryLookupResponse,
  DictionaryReadingOption,
  DictionarySenseItem,
} from '@ass/shared';

type UncachedLookup = Omit<DictionaryLookupResponse, 'cached'>;

const IDLE_CLOSE_MS = 10 * 60 * 1000; // 10 minutes
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CACHE_ENTRIES = 100;

const BLOCKED_URL_PATTERNS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googletagmanager.com',
  'google-analytics.com',
  'adservice.google',
  'pagead2.googlesyndication',
  'facebook.net',
  'connect.facebook',
  'tiktok.com',
  'clarity.ms',
  'hotjar.com',
  'sentry.io',
  'mgid.com',
  'taboola.com',
  'outbrain.com',
  'imasdk.googleapis.com',
  'adasia',
  'geniee',
  'criteo',
  'pubmatic',
  'rubiconproject',
  'openx.net',
  'amazon-adsystem',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];

const LAUNCH_ARGS = [
  '--disable-blink-features=AutomationControlled',
  '--disable-dev-shm-usage',
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-gpu',
  '--disable-extensions',
  '--mute-audio',
];

const WINDOWS_BROWSER_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];

let sharedBrowser: Browser | null = null;
let sharedContext: BrowserContext | null = null;
let browserLaunchPromise: Promise<BrowserContext> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let lookupQueue: Promise<unknown> = Promise.resolve();

const resultCache = new Map<string, { expiresAt: number; data: UncachedLookup }>();

function resetIdleTimer(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    void closeHanziiBrowser();
  }, IDLE_CLOSE_MS);
  idleTimer.unref?.();
}

export async function closeHanziiBrowser(): Promise<void> {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  const ctx = sharedContext;
  const br = sharedBrowser;
  sharedContext = null;
  sharedBrowser = null;
  browserLaunchPromise = null;
  try {
    if (ctx) await ctx.close();
  } catch {
    // ignore
  }
  try {
    if (br) await br.close();
  } catch {
    // ignore
  }
}

async function launchSystemBrowser(): Promise<Browser> {
  const attempts: Array<() => Promise<Browser>> = [
    () => chromium.launch({ channel: 'msedge', headless: true, args: LAUNCH_ARGS }),
    () => chromium.launch({ channel: 'chrome', headless: true, args: LAUNCH_ARGS }),
  ];

  if (process.platform === 'win32') {
    for (const exePath of WINDOWS_BROWSER_CANDIDATES) {
      if (fs.existsSync(exePath)) {
        attempts.push(() =>
          chromium.launch({ executablePath: exePath, headless: true, args: LAUNCH_ARGS }),
        );
      }
    }
  }

  attempts.push(() => chromium.launch({ headless: true, args: LAUNCH_ARGS }));

  let lastErr: unknown;
  for (const tryLaunch of attempts) {
    try {
      return await tryLaunch();
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Không khởi chạy được trình duyệt Headless (Edge/Chrome): ${
      lastErr instanceof Error ? lastErr.message : String(lastErr)
    }`,
  );
}

async function getBrowserContext(): Promise<BrowserContext> {
  if (sharedContext && sharedBrowser?.isConnected()) {
    resetIdleTimer();
    return sharedContext;
  }
  if (browserLaunchPromise) {
    return browserLaunchPromise;
  }

  browserLaunchPromise = (async () => {
    const browser = await launchSystemBrowser();
    browser.on('disconnected', () => {
      sharedBrowser = null;
      sharedContext = null;
      browserLaunchPromise = null;
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'vi-VN',
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    });

    await context.route('**/*', (route) => {
      const req = route.request();
      const resourceType = req.resourceType();
      if (resourceType === 'font' || resourceType === 'media') {
        return route.abort();
      }
      const lowerUrl = req.url().toLowerCase();
      if (BLOCKED_URL_PATTERNS.some((p) => lowerUrl.includes(p))) {
        return route.abort();
      }
      return route.continue();
    });

    sharedBrowser = browser;
    sharedContext = context;
    resetIdleTimer();
    return context;
  })();

  try {
    return await browserLaunchPromise;
  } catch (err) {
    browserLaunchPromise = null;
    throw err;
  }
}

interface RawDomExtraction {
  word: string;
  headword: string;
  primaryUrl: string;
  secondaryUrl: string;
  readings: DictionaryReadingOption[];
  entries: DictionaryEntryItem[];
  images: DictionaryImageItem[];
  synonyms: string[];
  antonyms: string[];
}

// Plain JS scripts (not TS functions) so tsx/esbuild keepNames never injects `__name(...)`
// into browser-evaluated code during `npm run dev`.
const PAGE_EXTRACT_SCRIPT = `(function(fallbackWord) {
  var cleanText = function(input) {
    return (input || '')
      .replace(/[\\u200b\\u00a0]/g, ' ')
      .replace(/[ \\t]+/g, ' ')
      .replace(/\\s*\\n\\s*/g, ' ')
      .trim();
  };

  var cleanPinyin = function(raw) {
    return cleanText(raw)
      .replace(/^[\\[\\(【\\s]+|[\\]\\)】\\s]+$/g, '')
      .replace(/\\s+/g, ' ')
      .trim();
  };

  var extractStructuredExample = function(exEl) {
    var clone = exEl.cloneNode(true);
    clone
      .querySelectorAll('.txt-explain, .txt-mean-explain, .mean-explain-alone, svg, button')
      .forEach(function(n) { n.remove(); });

    var lines = [];
    var pushLine = function(raw) {
      var t = cleanText(raw);
      if (!t || lines.indexOf(t) !== -1) return;
      lines.push(t);
    };

    var zhEl = clone.querySelector(
      '.ex-row simple-tradition, simple-tradition, .example-zh, .txt-example-zh, [class*="content-zh"]'
    );
    var pyEl = clone.querySelector(
      '.ex-phonetic, .example-py, .txt-pinyin, [class*="pinyin"]'
    );
    var viEl = clone.querySelector(
      '.example-vi, .txt-mean, .mean-example, [class*="content-vi"]'
    );

    if (!viEl) {
      var box = clone.querySelector('.box-example') || clone;
      var siblingDivs = Array.from(box.children).filter(function(child) {
        if (child.classList.contains('ex-row') || child.classList.contains('ex-phonetic')) {
          return false;
        }
        if (zhEl && (child === zhEl || child.contains(zhEl))) return false;
        if (pyEl && (child === pyEl || child.contains(pyEl))) return false;
        return cleanText(child.textContent).length > 0;
      });
      viEl = siblingDivs[siblingDivs.length - 1] || null;
    }

    if (zhEl || pyEl || viEl) {
      if (zhEl) pushLine(zhEl.textContent);
      if (pyEl) pushLine(pyEl.textContent);
      if (viEl) pushLine(viEl.textContent);
    }

    if (lines.length < 2) {
      var directBlocks = Array.from(clone.children).filter(function(child) {
        var tag = child.tagName.toLowerCase();
        if (['svg', 'button', 'icon', 'mat-icon'].indexOf(tag) !== -1) return false;
        return cleanText(child.textContent).length > 0;
      });
      if (directBlocks.length >= 2) {
        lines.length = 0;
        directBlocks.forEach(function(b) { pushLine(b.textContent); });
      }
    }

    if (lines.length === 0) {
      pushLine(clone.textContent);
    }

    var joined = lines.join('\\n');
    if (!joined || joined.length < 3 || joined.length > 400 || !/[\\u4e00-\\u9fff]/.test(joined)) {
      return '';
    }
    return joined;
  };

  var extractChineseExplanation = function(container) {
    if (!container) return '';
    var selectors = [
      '.txt-explain',
      '.txt-mean-explain',
      '.mean-explain-alone simple-tradition',
      '.mean-explain-alone',
      'app-examples .main-content > div:not(.list-exam) simple-tradition',
      'app-examples .main-content > div:not(.list-exam)',
      'app-examples [more-content] simple-tradition',
      'app-examples [more-content]'
    ];

    for (var i = 0; i < selectors.length; i++) {
      var el = container.querySelector(selectors[i]);
      if (!el || el.closest('.list-exam, example')) continue;
      var clone = el.cloneNode(true);
      clone.querySelectorAll('app-phonetic, .txt-pinyin, svg, button').forEach(function(n) { n.remove(); });
      var t = cleanText(clone.textContent);
      if (t && t.length >= 2 && /[\\u4e00-\\u9fff]/.test(t)) return t;
    }

    var mainContent = container.querySelector('app-examples .main-content, .box-example');
    if (mainContent) {
      var children = Array.from(mainContent.children);
      for (var j = 0; j < children.length; j++) {
        var child = children[j];
        if (child.classList.contains('list-exam') || child.tagName.toLowerCase() === 'example') {
          break;
        }
        if (child.querySelector('example, .list-exam')) continue;
        var clone2 = child.cloneNode(true);
        clone2.querySelectorAll('app-phonetic, .txt-pinyin, svg, button').forEach(function(n) { n.remove(); });
        var t2 = cleanText(clone2.textContent);
        if (t2 && t2.length >= 2 && /[\\u4e00-\\u9fff]/.test(t2)) return t2;
      }
    }

    var simpleNodes = Array.from(container.querySelectorAll('simple-tradition'));
    for (var k = 0; k < simpleNodes.length; k++) {
      var node = simpleNodes[k];
      if (node.closest('.box-mean, .list-exam, example, .example-item')) continue;
      var t3 = cleanText(node.textContent);
      if (t3 && t3.length >= 2 && /[\\u4e00-\\u9fff]/.test(t3)) return t3;
    }
    return '';
  };

  var root =
    document.querySelector('app-detail-word') ||
    document.querySelector('.box-detail') ||
    document.querySelector('.hanzii-result') ||
    document.body;

  var headwordEl =
    root.querySelector('#word .head-word .word') ||
    root.querySelector('.word-searched-pl') ||
    root.querySelector('.head-word');

  var rawHeadword = (cleanText(headwordEl && headwordEl.textContent).split(/\\s+/)[0] || '').trim();
  var word = fallbackWord || rawHeadword || '';
  var headword = rawHeadword || word;

  var pinyinCandidates = [];
  var pushPinyin = function(raw) {
    var cleaned = cleanPinyin(raw);
    if (!cleaned) return;
    if (/^[\\u4e00-\\u9fff]+$/.test(cleaned)) return;
    if (cleaned === cleaned.toUpperCase() && /[A-ZÀ-Ỹ]/.test(cleaned)) return;
    if (pinyinCandidates.indexOf(cleaned) === -1) pinyinCandidates.push(cleaned);
  };

  root
    .querySelectorAll('#word .pinyin-row .txt-pinyin:not(.txt-cn_vi), #word .list-pinyin .tab-pinyin, .pinyin-row .txt-pinyin:not(.txt-cn_vi)')
    .forEach(function(el) { pushPinyin(el.textContent); });

  if (pinyinCandidates.length === 0) {
    root
      .querySelectorAll('.txt-pinyin:not(.txt-cn_vi)')
      .forEach(function(el) { pushPinyin(el.textContent); });
  }

  var primaryPinyin = pinyinCandidates[0] || '';

  var hvNode = root.querySelector('#word .txt-cn_vi, .txt-cn_vi, .han-viet');
  var hanVietRaw = cleanText(hvNode && hvNode.textContent)
    .replace(/^[\\[\\(【\\s]+|[\\]\\)】\\s]+$/g, '')
    .trim();

  var hskLevel = '';
  root.querySelectorAll('#word .word-level .tags, .word-level .tags').forEach(function(el) {
    var txt = cleanText(el.textContent);
    if (!hskLevel && /^HSK\\s*\\d/i.test(txt)) {
      hskLevel = txt.toUpperCase().replace(/\\s+/g, ' ');
    }
  });

  var extractExamples = function(container, explanationText) {
    var exs = [];
    var exampleNodes = container.querySelectorAll(
      'app-examples .list-exam example, app-examples example, .example-item'
    );
    var targets = exampleNodes.length > 0
      ? exampleNodes
      : container.querySelectorAll('.box-example [class*="example-content"], .box-example');

    targets.forEach(function(exEl) {
      if (exs.length >= 2) return;
      if (exEl.matches('.txt-explain, .txt-mean-explain, .mean-explain-alone')) return;
      if (exEl.querySelector('example, .example-item')) return;
      var rawTxt = cleanText(exEl.textContent);
      if (explanationText && rawTxt === explanationText) return;
      var formatted = extractStructuredExample(exEl);
      if (formatted && formatted !== explanationText && exs.indexOf(formatted) === -1) {
        exs.push(formatted);
      }
    });
    return exs;
  };

  var viSenses = [];
  var zhSenses = [];
  var seenVi = new Set();
  var seenZh = new Set();

  root
    .querySelectorAll('.box-mean .txt-mean, .content-item .txt-mean, .txt-mean')
    .forEach(function(el, idx) {
      if (el.closest('example, .list-exam, .example-item')) return;
      var def = cleanText(el.textContent)
        .replace(/^[•·\\-–—]\\s*/, '')
        .replace(/^\\d+\\.\\s*/, '')
        .trim();
      if (!def || seenVi.has(def)) return;
      seenVi.add(def);

      var boxMean = el.closest('.box-mean');
      var container = el.closest('.content-item') || (boxMean && boxMean.parentElement) || el.parentElement;
      var explanation = extractChineseExplanation(container);
      var examples = container ? extractExamples(container, explanation) : [];

      var senseObj = {
        id: 'hanzii_ext_vi_' + idx,
        definition: def,
        examples: examples
      };
      if (idx === 0 && hskLevel) senseObj.level = hskLevel;
      if (explanation) senseObj.explanation = explanation;
      viSenses.push(senseObj);

      if (explanation && !seenZh.has(explanation)) {
        seenZh.add(explanation);
        zhSenses.push({
          id: 'hanzii_ext_zh_' + zhSenses.length,
          definition: explanation,
          examples: []
        });
      }
    });

  root
    .querySelectorAll('.txt-explain, .txt-mean-explain, .mean-explain-alone')
    .forEach(function(el) {
      var def = cleanText(el.textContent)
        .replace(/^[•·\\-–—]\\s*/, '')
        .replace(/^\\d+\\.\\s*/, '')
        .trim();
      if (!def || def.length < 2 || seenZh.has(def) || !/[\\u4e00-\\u9fff]/.test(def)) return;
      seenZh.add(def);
      zhSenses.push({
        id: 'hanzii_ext_zh_' + zhSenses.length,
        definition: def,
        examples: []
      });
    });

  var readings = pinyinCandidates.map(function(py, idx) {
    return {
      id: 'hanzii_pw_rd_' + idx + '_' + py,
      headword: headword,
      pos: '',
      reading: py,
      label: 'Pinyin',
      sourceUrl: window.location.href
    };
  });

  var entries = [];
  if (viSenses.length > 0) {
    var viBlock = { id: 'hanzii_ext_blk_vi', senses: viSenses };
    if (hanVietRaw) viBlock.guideword = 'Hán Việt: ' + hanVietRaw;
    entries.push({
      id: 'hanzii_ext_entry_vi',
      sourceId: 'hanzii',
      sourceName: 'Hanzii (Trung - Việt)',
      headword: headword,
      pos: '',
      reading: primaryPinyin || undefined,
      blocks: [viBlock],
      sourceUrl: window.location.href
    });
  }

  if (zhSenses.length > 0) {
    entries.push({
      id: 'hanzii_ext_entry_zh',
      sourceId: 'hanzii',
      sourceName: 'Hanzii (Giải thích 中文)',
      headword: headword,
      pos: '',
      reading: primaryPinyin || undefined,
      blocks: [{
        id: 'hanzii_ext_blk_zh',
        guideword: 'Định nghĩa tiếng Trung',
        senses: zhSenses
      }],
      sourceUrl: window.location.href
    });
  }

  var extractRelationWords = function(sectionId) {
    var section = document.getElementById(sectionId) || root.querySelector('#' + sectionId);
    if (!section) return [];
    var words = [];
    var pushWord = function(raw) {
      var cleaned = cleanText(raw).replace(/\\s+/g, '');
      if (!cleaned || cleaned.length > 20 || !/[\\u4e00-\\u9fff]/.test(cleaned)) return;
      if (words.indexOf(cleaned) === -1) words.push(cleaned);
    };

    var tiles = section.querySelectorAll('.tile:not(.tile-lock), a[href*="/search/word/"]');
    tiles.forEach(function(tile) {
      var linkEl = tile.querySelector('a[href*="/search/word/"]');
      var href = tile.getAttribute('href') || (linkEl && linkEl.getAttribute('href')) || '';
      var hrefMatch = href.match(/\\/search\\/word\\/([^/?#]+)/i);
      if (hrefMatch && hrefMatch[1]) {
        try {
          pushWord(decodeURIComponent(hrefMatch[1]));
          return;
        } catch (e) {
          pushWord(hrefMatch[1]);
          return;
        }
      }
      var st = tile.querySelector('simple-tradition');
      if (st) {
        pushWord(st.textContent || '');
        return;
      }
      var clone = tile.cloneNode(true);
      clone.querySelectorAll('.txt-pinyin, .txt-cn_vi, .han-viet, app-phonetic, svg, button').forEach(function(n) { n.remove(); });
      var cjkMatch = (clone.textContent || '').match(/[\\u4e00-\\u9fff]+/g);
      pushWord(cjkMatch ? cjkMatch.join('') : '');
    });
    return words;
  };

  var synonyms = extractRelationWords('syno');
  var antonyms = extractRelationWords('anto');

  var extractCurrentImages = function() {
    var imgSection = document.getElementById('image') || root.querySelector('#image');
    if (!imgSection || imgSection.classList.contains('defer-placeholder--image')) return [];
    var items = [];
    var seenUrls = new Set();

    var activeBtn = imgSection.querySelector('.src-seg__opt.active, .src-seg__opt[aria-checked="true"]');
    var activeBtnText = cleanText(activeBtn && activeBtn.textContent);

    var imgNodes = imgSection.querySelectorAll(
      '.thumbnail-img:not(.thumbnail-img--default) img:not(.thumb-blur), .img-layout img:not(.thumb-blur), img.thumb-extra'
    );
    imgNodes.forEach(function(imgEl) {
      if (imgEl.closest('.thumbnail-img--default')) return;
      var rawSrc = (imgEl.currentSrc || imgEl.getAttribute('src') || imgEl.getAttribute('data-src') || '').trim();
      if (!rawSrc || !/^https?:\\/\\//i.test(rawSrc)) return;
      if (/assets\\/images\\/|no[-_]?image|default[-_]?img|placeholder/i.test(rawSrc)) return;
      if (seenUrls.has(rawSrc)) return;
      seenUrls.add(rawSrc);

      var slide = imgEl.closest('.mean-slide') || (imgEl.parentElement && imgEl.parentElement.parentElement);
      var capNode = slide && slide.querySelector('.mean-slide-text, .mean-caption, div[title]');
      var captionRaw = cleanText((capNode && capNode.getAttribute('title')) || imgEl.getAttribute('alt'));
      var cleanCaption = captionRaw && !/^hanzii\\s+chinese\\s+dictionary$/i.test(captionRaw) ? captionRaw : '';
      var isSvg = /\\.svg(\\?|$)/i.test(rawSrc) || Boolean(imgEl.closest('.thumbnail-img--svg'));
      var typeLabel = activeBtnText || (isSvg ? 'Tranh vẽ' : 'Ảnh gốc');
      var label = cleanCaption ? (typeLabel + ' · ' + cleanCaption) : typeLabel;
      var pvTag = slide && slide.querySelector('.pv-tag, a.pv-tag');
      var credit = cleanText(pvTag && pvTag.textContent) || undefined;

      var item = { id: 'hanzii_img_' + items.length, url: rawSrc };
      if (label) item.label = label;
      if (credit) item.source = credit;
      items.push(item);
    });
    return items;
  };

  var images = extractCurrentImages();

  return {
    word: word,
    headword: headword,
    primaryUrl: window.location.href,
    secondaryUrl: 'https://www.mdbg.net/chinese/dictionary?page=worddict&wdrst=0&wdqb=' + encodeURIComponent(word),
    readings: readings,
    entries: entries,
    images: images,
    synonyms: synonyms,
    antonyms: antonyms
  };
})`;

const EXTRACT_IMAGES_SCRIPT = `(function() {
  var cleanText = function(input) {
    return (input || '')
      .replace(/[\\u200b\\u00a0]/g, ' ')
      .replace(/[ \\t]+/g, ' ')
      .trim();
  };

  var imgSection = document.getElementById('image');
  if (!imgSection || imgSection.classList.contains('defer-placeholder--image')) return [];
  var items = [];
  var seenUrls = new Set();
  var activeBtn = imgSection.querySelector('.src-seg__opt.active, .src-seg__opt[aria-checked="true"]');
  var activeBtnText = cleanText(activeBtn && activeBtn.textContent);

  var imgNodes = imgSection.querySelectorAll(
    '.thumbnail-img:not(.thumbnail-img--default) img:not(.thumb-blur), .img-layout img:not(.thumb-blur), img.thumb-extra'
  );
  imgNodes.forEach(function(imgEl) {
    if (imgEl.closest('.thumbnail-img--default')) return;
    var rawSrc = (imgEl.currentSrc || imgEl.getAttribute('src') || imgEl.getAttribute('data-src') || '').trim();
    if (!rawSrc || !/^https?:\\/\\//i.test(rawSrc)) return;
    if (/assets\\/images\\/|no[-_]?image|default[-_]?img|placeholder/i.test(rawSrc)) return;
    if (seenUrls.has(rawSrc)) return;
    seenUrls.add(rawSrc);

    var slide = imgEl.closest('.mean-slide') || (imgEl.parentElement && imgEl.parentElement.parentElement);
    var capNode = slide && slide.querySelector('.mean-slide-text, .mean-caption, div[title]');
    var captionRaw = cleanText((capNode && capNode.getAttribute('title')) || imgEl.getAttribute('alt'));
    var cleanCaption = captionRaw && !/^hanzii\\s+chinese\\s+dictionary$/i.test(captionRaw) ? captionRaw : '';
    var isSvg = /\\.svg(\\?|$)/i.test(rawSrc) || Boolean(imgEl.closest('.thumbnail-img--svg'));
    var typeLabel = activeBtnText || (isSvg ? 'Tranh vẽ' : 'Ảnh gốc');
    var label = cleanCaption ? (typeLabel + ' · ' + cleanCaption) : typeLabel;
    var pvTag = slide && slide.querySelector('.pv-tag, a.pv-tag');
    var credit = cleanText(pvTag && pvTag.textContent) || undefined;

    var item = { id: 'hanzii_img_' + items.length, url: rawSrc };
    if (label) item.label = label;
    if (credit) item.source = credit;
    items.push(item);
  });
  return items;
})`;

async function runPlaywrightLookup(word: string): Promise<UncachedLookup> {
  const hanziiUrl = `https://hanzii.net/search/word/${encodeURIComponent(word)}?hl=vi`;
  const mdbgUrl = `https://www.mdbg.net/chinese/dictionary?page=worddict&wdrst=0&wdqb=${encodeURIComponent(word)}`;

  const context = await getBrowserContext();
  const page = await context.newPage();

  try {
    await page.goto(hanziiUrl, { waitUntil: 'domcontentloaded', timeout: 22000 });

    // Wait for Angular to render meanings
    await page
      .waitForSelector('app-detail-word .txt-mean, .box-mean .txt-mean', { timeout: 12000 })
      .catch(() => null);

    // Wait for #image to mount, then scroll it into view to trigger Angular @defer (on viewport)
    await page.waitForSelector('#image', { timeout: 4000 }).catch(() => null);
    await page
      .evaluate(() => {
        const imgEl = document.getElementById('image');
        if (imgEl) imgEl.scrollIntoView({ behavior: 'instant', block: 'center' });
      })
      .catch(() => null);

    // Wait for #image hydration & first image URL (up to 4s)
    await page
      .waitForFunction(
        () => {
          const sec = document.getElementById('image');
          if (!sec || sec.classList.contains('defer-placeholder--image')) return false;
          if (sec.querySelector('.thumbnail-img--default')) return true;
          const img = sec.querySelector(
            '.thumbnail-img:not(.thumbnail-img--default) img:not(.thumb-blur), img.thumb-extra',
          ) as HTMLImageElement | null;
          return Boolean(
            img && /^https?:\/\//i.test(img.currentSrc || img.getAttribute('src') || ''),
          );
        },
        { timeout: 4000 },
      )
      .catch(() => null);

    const extracted = (await page.evaluate(
      `(${PAGE_EXTRACT_SCRIPT})(${JSON.stringify(word)})`,
    )) as RawDomExtraction;

    // Collect images from BOTH "Ảnh gốc" and "Tranh vẽ" tabs if toggle exists
    const allImages: DictionaryImageItem[] = [];
    const seenUrls = new Set<string>();
    const mergeImages = (imgs: DictionaryImageItem[]) => {
      for (const img of imgs) {
        if (!img?.url || seenUrls.has(img.url)) continue;
        seenUrls.add(img.url);
        allImages.push({ ...img, id: `hanzii_img_${allImages.length}` });
      }
    };
    mergeImages(extracted.images);

    const toggleButtons = page.locator('#image .src-seg__opt');
    const toggleCount = await toggleButtons.count().catch(() => 0);
    if (toggleCount >= 2) {
      for (let i = 0; i < toggleCount; i += 1) {
        const btn = toggleButtons.nth(i);
        const isAlreadyActive = await btn
          .evaluate(
            (el) => el.classList.contains('active') || el.getAttribute('aria-checked') === 'true',
          )
          .catch(() => false);
        if (isAlreadyActive) continue;

        try {
          await btn.click({ timeout: 2000 });
          const existingUrls = Array.from(seenUrls);
          await page
            .waitForFunction(
              (prevUrls: string[]) => {
                const sec = document.getElementById('image');
                if (!sec) return true;
                if (sec.querySelector('.thumbnail-img--default')) return true;
                const imgs = Array.from(
                  sec.querySelectorAll(
                    '.thumbnail-img:not(.thumbnail-img--default) img:not(.thumb-blur), .img-layout img:not(.thumb-blur), img.thumb-extra',
                  ),
                ) as HTMLImageElement[];
                return imgs.some((im) => {
                  const s = (im.currentSrc || im.getAttribute('src') || '').trim();
                  return /^https?:\/\//i.test(s) && !prevUrls.includes(s);
                });
              },
              existingUrls,
              { timeout: 2200 },
            )
            .catch(() => null);

          const altImgs = (await page.evaluate(
            `(${EXTRACT_IMAGES_SCRIPT})()`,
          )) as DictionaryImageItem[];
          mergeImages(altImgs);
        } catch {
          // ignore toggle failure
        }
      }
    }

    return {
      lang: 'zh',
      word: extracted.word || word,
      primaryUrl: extracted.primaryUrl || hanziiUrl,
      secondaryUrl: extracted.secondaryUrl || mdbgUrl,
      readings: extracted.readings,
      entries: extracted.entries,
      ...(allImages.length > 0 ? { images: allImages } : {}),
      ...(extracted.synonyms.length > 0 ? { synonyms: extracted.synonyms } : {}),
      ...(extracted.antonyms.length > 0 ? { antonyms: extracted.antonyms } : {}),
      oxford: { word, sourceUrl: hanziiUrl, entries: [] },
      cambridge: { word, sourceUrl: hanziiUrl, entries: [] },
    };
  } finally {
    await page.close().catch(() => {});
    resetIdleTimer();
  }
}

export async function lookupHanziiWithPlaywright(
  rawWord: string,
  options?: { refresh?: boolean },
): Promise<UncachedLookup> {
  const word = rawWord.trim();
  const hanziiUrl = `https://hanzii.net/search/word/${encodeURIComponent(word)}?hl=vi`;
  const mdbgUrl = `https://www.mdbg.net/chinese/dictionary?page=worddict&wdrst=0&wdqb=${encodeURIComponent(word)}`;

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

  const cacheKey = word.toLowerCase();
  if (!options?.refresh) {
    const cached = resultCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
  }

  // Serialize lookups through a lightweight queue to avoid browser race conditions
  const task = lookupQueue.then(() => runPlaywrightLookup(word));
  lookupQueue = task.catch(() => {});

  const data = await task;
  if (data.entries.length > 0) {
    if (resultCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = resultCache.keys().next().value;
      if (oldestKey !== undefined) resultCache.delete(oldestKey);
    }
    resultCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data,
    });
  }
  return data;
}
