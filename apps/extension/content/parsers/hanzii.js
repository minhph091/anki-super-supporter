(() => {
  const ASS = window.__ASS__;
  if (!ASS) return;
  const { cleanText, showToast, showSyncFab } = ASS;

  const cleanPinyin = (raw) =>
    cleanText(raw)
      .replace(/^[\[\(【\s]+|[\]\)】\s]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const getWordFromUrl = () => {
    const m = window.location.pathname.match(/\/search\/word\/([^/?#]+)/i);
    if (!m?.[1]) return '';
    try {
      return decodeURIComponent(m[1]).trim();
    } catch {
      return m[1].trim();
    }
  };

  /**
   * Extracts a Hanzii example block as newline-separated parts:
   * Line 1: Chinese sentence
   * Line 2: Pinyin (if present)
   * Line 3: Vietnamese translation (if present)
   */
  function extractStructuredExample(exEl) {
    // Clone and remove any Chinese explanation nodes so they don't mix into the example
    const clone = exEl.cloneNode(true);
    clone
      .querySelectorAll('.txt-explain, .txt-mean-explain, .mean-explain-alone, svg, button')
      .forEach((n) => n.remove());

    const lines = [];
    const pushLine = (raw) => {
      const t = cleanText(raw);
      if (!t || lines.includes(t)) return;
      lines.push(t);
    };

    // 1. Try explicit semantic sub-elements first (Hanzii <example> uses .ex-row > simple-tradition, .ex-phonetic, and a sibling div for Vietnamese)
    const zhEl = clone.querySelector(
      '.ex-row simple-tradition, simple-tradition, .example-zh, .txt-example-zh, [class*="content-zh"]',
    );
    const pyEl = clone.querySelector('.ex-phonetic, .example-py, .txt-pinyin, [class*="pinyin"]');
    let viEl = clone.querySelector(
      '.example-vi, .txt-mean, .mean-example, [class*="content-vi"]',
    );

    if (!viEl) {
      const box = clone.querySelector('.box-example') || clone;
      const siblingDivs = Array.from(box.children).filter((child) => {
        if (child.classList.contains('ex-row') || child.classList.contains('ex-phonetic')) {
          return false;
        }
        if (zhEl && (child === zhEl || child.contains(zhEl))) return false;
        if (pyEl && (child === pyEl || child.contains(pyEl))) return false;
        return cleanText(child.textContent || '').length > 0;
      });
      viEl = siblingDivs[siblingDivs.length - 1] || null;
    }

    if (zhEl || pyEl || viEl) {
      if (zhEl) pushLine(zhEl.textContent || '');
      if (pyEl) pushLine(pyEl.textContent || '');
      if (viEl) pushLine(viEl.textContent || '');
    }

    // 2. Fallback: walk direct block children
    if (lines.length < 2) {
      const directBlocks = Array.from(clone.children).filter((child) => {
        const tag = child.tagName.toLowerCase();
        if (['svg', 'button', 'icon', 'mat-icon'].includes(tag)) return false;
        return cleanText(child.textContent || '').length > 0;
      });
      if (directBlocks.length >= 2) {
        lines.length = 0;
        directBlocks.forEach((b) => pushLine(b.textContent || ''));
      }
    }

    // 3. Final fallback: raw textContent
    if (lines.length === 0) {
      pushLine(clone.textContent || '');
    }

    const joined = lines.join('\n');
    if (!joined || joined.length < 3 || joined.length > 400 || !/[\u4e00-\u9fff]/.test(joined)) {
      return '';
    }
    return joined;
  }

  /**
   * Extracts the Chinese explanation (định nghĩa tiếng Trung) inside a meaning container.
   * On Hanzii, `explainTmpl` is projected inside `<app-examples>`'s `.main-content` right before
   * `.list-exam` (containing `<simple-tradition>`), or in `.mean-explain-alone` / `.txt-explain`.
   */
  function extractChineseExplanationFromContainer(container) {
    if (!container) return '';

    const selectors = [
      '.txt-explain',
      '.txt-mean-explain',
      '.mean-explain-alone simple-tradition',
      '.mean-explain-alone',
      'app-examples .main-content > div:not(.list-exam) simple-tradition',
      'app-examples .main-content > div:not(.list-exam)',
      'app-examples [more-content] simple-tradition',
      'app-examples [more-content]',
    ];

    for (const sel of selectors) {
      const el = container.querySelector(sel);
      if (!el) continue;
      if (el.closest('.list-exam, example')) continue;
      const clone = el.cloneNode(true);
      clone.querySelectorAll('app-phonetic, .txt-pinyin, svg, button').forEach((n) => n.remove());
      const t = cleanText(clone.textContent || '');
      if (t && t.length >= 2 && /[\u4e00-\u9fff]/.test(t)) {
        return t;
      }
    }

    // Fallback: any direct child inside app-examples .main-content before .list-exam
    const mainContent = container.querySelector('app-examples .main-content, .box-example');
    if (mainContent) {
      for (const child of Array.from(mainContent.children)) {
        if (child.classList.contains('list-exam') || child.tagName.toLowerCase() === 'example') {
          break;
        }
        if (child.querySelector('example, .list-exam')) continue;
        const clone = child.cloneNode(true);
        clone.querySelectorAll('app-phonetic, .txt-pinyin, svg, button').forEach((n) => n.remove());
        const t = cleanText(clone.textContent || '');
        if (t && t.length >= 2 && /[\u4e00-\u9fff]/.test(t)) {
          return t;
        }
      }
    }
    // Fallback 2: any <simple-tradition> inside container outside .box-mean and outside .list-exam / <example>
    const simpleNodes = container.querySelectorAll('simple-tradition');
    for (const node of Array.from(simpleNodes)) {
      if (node.closest('.box-mean, .list-exam, example, .example-item')) continue;
      const t = cleanText(node.textContent || '');
      if (t && t.length >= 2 && /[\u4e00-\u9fff]/.test(t)) {
        return t;
      }
    }
    return '';
  }

  function extractHanziiFromDom(fallbackWord = '') {
    const root =
      document.querySelector('app-detail-word') ||
      document.querySelector('.box-detail') ||
      document.querySelector('.hanzii-result') ||
      document.body;

    const headwordEl =
      root.querySelector('#word .head-word .word') ||
      root.querySelector('.word-searched-pl') ||
      root.querySelector('.head-word');

    const rawHeadword = cleanText(headwordEl?.textContent || '')
      .split(/\s+/)[0]
      ?.trim();
    const word = getWordFromUrl() || fallbackWord || rawHeadword || '';
    const headword = rawHeadword || word;

    // Extract Pinyin (excluding Hán Việt .txt-cn_vi)
    const pinyinCandidates = [];
    const pushPinyin = (raw) => {
      const cleaned = cleanPinyin(raw);
      if (!cleaned) return;
      if (/^[\u4e00-\u9fff]+$/.test(cleaned)) return;
      if (cleaned === cleaned.toUpperCase() && /[A-ZÀ-Ỹ]/.test(cleaned)) return;
      if (!pinyinCandidates.includes(cleaned)) pinyinCandidates.push(cleaned);
    };

    root
      .querySelectorAll(
        '#word .pinyin-row .txt-pinyin:not(.txt-cn_vi), #word .list-pinyin .tab-pinyin, .pinyin-row .txt-pinyin:not(.txt-cn_vi)',
      )
      .forEach((el) => pushPinyin(el.textContent || ''));

    if (pinyinCandidates.length === 0) {
      root
        .querySelectorAll('.txt-pinyin:not(.txt-cn_vi)')
        .forEach((el) => pushPinyin(el.textContent || ''));
    }

    const primaryPinyin = pinyinCandidates[0] || '';

    // Extract Hán Việt (if available)
    const hanVietRaw = cleanText(
      root.querySelector('#word .txt-cn_vi, .txt-cn_vi, .han-viet')?.textContent || '',
    )
      .replace(/^[\[\(【\s]+|[\]\)】\s]+$/g, '')
      .trim();

    // Extract HSK level badge if present
    let hskLevel = '';
    root.querySelectorAll('#word .word-level .tags, .word-level .tags').forEach((el) => {
      const txt = cleanText(el.textContent || '');
      if (!hskLevel && /^HSK\s*\d/i.test(txt)) {
        hskLevel = txt.toUpperCase().replace(/\s+/g, ' ');
      }
    });

    const extractExamplesFromContainer = (container, explanationText) => {
      const exs = [];
      const exampleNodes = container.querySelectorAll(
        'app-examples .list-exam example, app-examples example, .example-item',
      );
      const targets =
        exampleNodes.length > 0
          ? exampleNodes
          : container.querySelectorAll('.box-example [class*="example-content"], .box-example');

      targets.forEach((exEl) => {
        if (exs.length >= 2) return;
        if (exEl.matches('.txt-explain, .txt-mean-explain, .mean-explain-alone')) return;
        if (exEl.querySelector('example, .example-item')) return;
        const rawTxt = cleanText(exEl.textContent || '');
        if (explanationText && rawTxt === explanationText) return;
        const formatted = extractStructuredExample(exEl);
        if (formatted && formatted !== explanationText && !exs.includes(formatted)) {
          exs.push(formatted);
        }
      });
      return exs;
    };

    const extractMeaningsFromRoot = (scanRoot) => {
      const vi = [];
      const zh = [];
      const seenVi = new Set();
      const seenZh = new Set();

      scanRoot
        .querySelectorAll('.box-mean .txt-mean, .content-item .txt-mean, .txt-mean')
        .forEach((el, idx) => {
          if (el.closest('example, .list-exam, .example-item')) return;
          const def = cleanText(el.textContent || '')
            .replace(/^[•·\-–—]\s*/, '')
            .replace(/^\d+\.\s*/, '')
            .trim();
          if (!def || seenVi.has(def)) return;
          seenVi.add(def);

          const container =
            el.closest('.content-item') ||
            el.closest('.box-mean')?.parentElement ||
            el.parentElement;
          const explanation = extractChineseExplanationFromContainer(container);
          const examples = container ? extractExamplesFromContainer(container, explanation) : [];

          vi.push({
            id: `hanzii_ext_vi_${idx}`,
            ...(idx === 0 && hskLevel ? { level: hskLevel } : {}),
            definition: def,
            ...(explanation ? { explanation } : {}),
            examples,
          });

          if (explanation && !seenZh.has(explanation)) {
            seenZh.add(explanation);
            zh.push({
              id: `hanzii_ext_zh_${zh.length}`,
              definition: explanation,
              examples: [],
            });
          }
        });

      return { vi, zh, seenZh };
    };

    // 1. Vietnamese meanings + paired Chinese explanation right beneath each meaning
    let { vi: viSenses, zh: zhSenses, seenZh: seenZhDefs } = extractMeaningsFromRoot(root);
    if (viSenses.length === 0 && root !== document.body) {
      ({ vi: viSenses, zh: zhSenses, seenZh: seenZhDefs } = extractMeaningsFromRoot(document.body));
    }

    // Also catch any standalone Chinese explanations anywhere in detail root
    root
      .querySelectorAll('.txt-explain, .txt-mean-explain, .mean-explain-alone')
      .forEach((el) => {
        const def = cleanText(el.textContent || '')
          .replace(/^[•·\-–—]\s*/, '')
          .replace(/^\d+\.\s*/, '')
          .trim();
        if (!def || def.length < 2 || seenZhDefs.has(def)) return;
        if (!/[\u4e00-\u9fff]/.test(def)) return;
        seenZhDefs.add(def);
        zhSenses.push({
          id: `hanzii_ext_zh_${zhSenses.length}`,
          definition: def,
          examples: [],
        });
      });

    const readings = pinyinCandidates.map((py, idx) => ({
      id: `hanzii_ext_rd_${idx}_${py}`,
      headword,
      pos: '',
      reading: py,
      label: 'Pinyin',
      sourceUrl: window.location.href,
    }));

    const entries = [];
    if (viSenses.length > 0) {
      entries.push({
        id: 'hanzii_ext_entry_vi',
        sourceId: 'hanzii',
        sourceName: 'Hanzii (Trung - Việt)',
        headword,
        pos: '',
        reading: primaryPinyin || undefined,
        blocks: [
          {
            id: 'hanzii_ext_blk_vi',
            ...(hanVietRaw ? { guideword: `Hán Việt: ${hanVietRaw}` } : {}),
            senses: viSenses,
          },
        ],
        sourceUrl: window.location.href,
      });
    }

    if (zhSenses.length > 0) {
      entries.push({
        id: 'hanzii_ext_entry_zh',
        sourceId: 'hanzii',
        sourceName: 'Hanzii (Giải thích 中文)',
        headword,
        pos: '',
        reading: primaryPinyin || undefined,
        blocks: [
          {
            id: 'hanzii_ext_blk_zh',
            guideword: 'Định nghĩa tiếng Trung',
            senses: zhSenses,
          },
        ],
        sourceUrl: window.location.href,
      });
    }

    // Extract Synonyms (#syno) & Antonyms (#anto) from Hanzii's app-compound-strip
    const extractRelationWords = (sectionId) => {
      const section = document.getElementById(sectionId) || root.querySelector(`#${sectionId}`);
      if (!section) return [];
      const words = [];
      const pushWord = (raw) => {
        const cleaned = cleanText(raw).replace(/\s+/g, '');
        if (!cleaned || cleaned.length > 20 || !/[\u4e00-\u9fff]/.test(cleaned)) return;
        if (!words.includes(cleaned)) words.push(cleaned);
      };

      const tiles = section.querySelectorAll('.tile:not(.tile-lock), a[href*="/search/word/"]');
      tiles.forEach((tile) => {
        const href = tile.getAttribute('href') || tile.querySelector('a[href*="/search/word/"]')?.getAttribute('href') || '';
        const hrefMatch = href.match(/\/search\/word\/([^/?#]+)/i);
        if (hrefMatch?.[1]) {
          try {
            pushWord(decodeURIComponent(hrefMatch[1]));
            return;
          } catch {
            pushWord(hrefMatch[1]);
            return;
          }
        }
        const st = tile.querySelector('simple-tradition');
        if (st) {
          pushWord(st.textContent || '');
          return;
        }
        const clone = tile.cloneNode(true);
        clone.querySelectorAll('.txt-pinyin, .txt-cn_vi, .han-viet, app-phonetic, svg, button').forEach((n) => n.remove());
        const cjk = (clone.textContent || '').match(/[\u4e00-\u9fff]+/g)?.join('') || '';
        pushWord(cjk);
      });
      return words;
    };

    const synonyms = extractRelationWords('syno');
    const antonyms = extractRelationWords('anto');

    // Extract Illustration Images from Hanzii's #image section (both Ảnh gốc & Tranh vẽ)
    const extractImagesFromCurrentTab = (tabLabel = '') => {
      const imgSection = document.getElementById('image') || root.querySelector('#image');
      if (!imgSection || imgSection.classList.contains('defer-placeholder--image')) return [];
      const items = [];
      const seenUrls = new Set();

      const activeBtnText =
        tabLabel ||
        cleanText(
          imgSection.querySelector('.src-seg__opt.active, .src-seg__opt[aria-checked="true"]')
            ?.textContent || '',
        );

      const imgNodes = imgSection.querySelectorAll(
        '.thumbnail-img:not(.thumbnail-img--default) img:not(.thumb-blur), .img-layout img:not(.thumb-blur), img.thumb-extra',
      );
      imgNodes.forEach((imgEl) => {
        if (imgEl.closest('.thumbnail-img--default')) return;
        const rawSrc = (
          imgEl.currentSrc ||
          imgEl.getAttribute('src') ||
          imgEl.getAttribute('data-src') ||
          ''
        ).trim();
        if (!rawSrc || !/^https?:\/\//i.test(rawSrc)) return;
        if (/assets\/images\/|no[-_]?image|default[-_]?img|placeholder/i.test(rawSrc)) {
          return;
        }
        if (seenUrls.has(rawSrc)) return;
        seenUrls.add(rawSrc);

        const slide = imgEl.closest('.mean-slide') || imgEl.parentElement?.parentElement;
        const captionRaw = cleanText(
          slide?.querySelector('.mean-slide-text, .mean-caption, div[title]')?.getAttribute('title') ||
            imgEl.getAttribute('alt') ||
            '',
        );
        const cleanCaption =
          captionRaw && !/^hanzii\s+chinese\s+dictionary$/i.test(captionRaw) ? captionRaw : '';
        const isSvg = /\.svg(\?|$)/i.test(rawSrc) || Boolean(imgEl.closest('.thumbnail-img--svg'));
        const typeLabel = activeBtnText || (isSvg ? 'Tranh vẽ' : 'Ảnh gốc');
        const label = cleanCaption ? `${typeLabel} · ${cleanCaption}` : typeLabel;
        const credit =
          cleanText(slide?.querySelector('.pv-tag, a.pv-tag')?.textContent || '') || undefined;

        items.push({
          id: `hanzii_img_${items.length}_${rawSrc.slice(-12)}`,
          url: rawSrc,
          ...(label ? { label } : {}),
          ...(credit ? { source: credit } : {}),
        });
      });

      return items;
    };

    const images = extractImagesFromCurrentTab();

    return {
      lang: 'zh',
      word,
      primaryUrl: window.location.href,
      secondaryUrl: `https://www.mdbg.net/chinese/dictionary?page=worddict&wdrst=0&wdqb=${encodeURIComponent(word)}`,
      readings,
      entries,
      ...(images.length > 0 ? { images } : {}),
      ...(synonyms.length > 0 ? { synonyms } : {}),
      ...(antonyms.length > 0 ? { antonyms } : {}),
    };
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /**
   * Collects images from BOTH "Ảnh gốc" (photo) and "Tranh vẽ" (svg) tabs in Hanzii's #image section,
   * scrolling #image into view to trigger Angular's @defer(on viewport) if needed.
   */
  async function extractHanziiWithAllImages(fallbackWord = '') {
    const imgSection = document.getElementById('image');
    if (imgSection && imgSection.classList.contains('defer-placeholder--image')) {
      try {
        imgSection.scrollIntoView({ behavior: 'instant', block: 'center' });
      } catch {
        // ignore
      }
      for (let i = 0; i < 15; i += 1) {
        await sleep(150);
        const curr = document.getElementById('image');
        if (curr && !curr.classList.contains('defer-placeholder--image')) break;
      }
    }

    // Wait briefly for the first active tab image to finish loading from Hanzii's image API
    let basePayload = extractHanziiFromDom(fallbackWord);
    if (!basePayload.images || basePayload.images.length === 0) {
      for (let i = 0; i < 12; i += 1) {
        await sleep(150);
        basePayload = extractHanziiFromDom(fallbackWord);
        if (basePayload.images && basePayload.images.length > 0) break;
      }
    }

    const collected = [];
    const seen = new Set();
    const mergeImages = (imgs) => {
      if (!Array.isArray(imgs)) return;
      for (const img of imgs) {
        if (!img?.url || seen.has(img.url)) continue;
        seen.add(img.url);
        collected.push({ ...img, id: `hanzii_img_${collected.length}` });
      }
    };

    mergeImages(basePayload.images);

    // Check if Hanzii has the "Ảnh gốc" / "Tranh vẽ" toggle buttons (.src-seg__opt)
    const freshImgSection = document.getElementById('image');
    const toggleBtns = freshImgSection
      ? Array.from(freshImgSection.querySelectorAll('.src-seg__opt[role="radio"], .src-seg__opt'))
      : [];

    if (toggleBtns.length >= 2) {
      const originalActive =
        toggleBtns.find(
          (b) => b.classList.contains('active') || b.getAttribute('aria-checked') === 'true',
        ) || toggleBtns[0];
      const otherBtns = toggleBtns.filter((b) => b !== originalActive);

      for (const btn of otherBtns) {
        const prevUrlsKey = Array.from(seen).join('|');
        try {
          btn.click();
        } catch {
          continue;
        }
        // Poll up to 1.8s for the alternate tab's image(s) to load
        for (let i = 0; i < 12; i += 1) {
          await sleep(150);
          const altPayload = extractHanziiFromDom(fallbackWord);
          const hasNew = (altPayload.images || []).some((img) => img?.url && !seen.has(img.url));
          if (hasNew) {
            mergeImages(altPayload.images);
            break;
          }
          // If the alternate tab has no image and shows default placeholder, stop waiting early
          const hasDefault = Boolean(
            document.querySelector('#image .thumbnail-img--default'),
          );
          if (hasDefault && i >= 3) break;
          if (prevUrlsKey && i >= 10) break;
        }
      }

      // Restore the user's original active tab ("Ảnh gốc" / "Tranh vẽ")
      if (originalActive) {
        try {
          originalActive.click();
        } catch {
          // ignore
        }
      }
    }

    return {
      ...basePayload,
      ...(collected.length > 0 ? { images: collected } : {}),
    };
  }

  let fabShown = false;
  function maybeShowManualFab() {
    if (fabShown) return;
    const payload = extractHanziiFromDom();
    if (payload.entries.length === 0) return;
    fabShown = true;
    const py = payload.readings[0]?.reading ? ` (${payload.readings[0].reading})` : '';
    showSyncFab(`⟳ Đồng bộ Hanzii "${payload.word}"${py} → Studio`, async () => {
      const fresh = await extractHanziiWithAllImages();
      chrome.runtime.sendMessage({ type: 'ASS_SYNC_HANZII', payload: fresh }, (response) => {
        if (response?.ok) {
          const imgNote = fresh.images?.length ? ` · ${fresh.images.length} ảnh` : '';
          showToast(
            `✓ Đã đồng bộ Hanzii "${fresh.word}" (${fresh.entries.length} mục từ${imgNote}) sang Studio!`,
            true,
          );
        } else {
          showToast(`✗ Không đồng bộ được (${response?.error || 'Server offline'})`, false);
        }
      });
    });
  }

  // Check if this tab was opened by Studio for background auto-sync
  chrome.runtime.sendMessage({ type: 'ASS_CHECK_AUTO_SYNC_TAB' }, (info) => {
    const isAutoTab = Boolean(info?.isAutoSyncTab && info?.site === 'hanzii');
    const targetWord = info?.word || getWordFromUrl();

    if (!isAutoTab) {
      let tries = 0;
      const pollManual = setInterval(() => {
        tries += 1;
        maybeShowManualFab();
        if (fabShown || tries >= 20) clearInterval(pollManual);
      }, 600);
      return;
    }

    // Background auto-sync mode: poll until Angular renders meanings, pinyin, relations & images
    const startedAt = Date.now();
    const maxWaitMs = 18000;
    let firstMeaningAt = 0;
    let triggeredImageDefer = false;

    const trySyncNow = () => {
      // Trigger Angular @defer (on viewport) for #image if still showing placeholder
      const imgPlaceholder = document.querySelector('#image.defer-placeholder--image');
      if (imgPlaceholder && !triggeredImageDefer) {
        triggeredImageDefer = true;
        try {
          imgPlaceholder.scrollIntoView({ behavior: 'instant', block: 'center' });
        } catch {
          // ignore
        }
      }

      let payload;
      try {
        payload = extractHanziiFromDom(targetWord);
      } catch (err) {
        console.error('[ASS Hanzii] extract error:', err);
        return false;
      }

      const hasMeanings = payload.entries.length > 0;
      const hasPinyin = payload.readings.length > 0;
      const hasExplanation = payload.entries.some((e) =>
        e.blocks.some((b) => b.senses.some((s) => Boolean(s.explanation))),
      );
      const imageStillLoading = Boolean(
        document.querySelector('#image.defer-placeholder--image'),
      );

      if (hasMeanings) {
        if (!firstMeaningAt) firstMeaningAt = Date.now();
        const elapsedSinceMeaning = Date.now() - firstMeaningAt;
        const hasImages = Array.isArray(payload.images) && payload.images.length > 0;
        // Wait for pinyin, explanations, and initial image hydration before switching Ảnh gốc / Tranh vẽ
        const hydratedEnough =
          (hasPinyin && hasExplanation && (!imageStillLoading || hasImages) && elapsedSinceMeaning >= 900) ||
          elapsedSinceMeaning >= 2600;
        if (hydratedEnough) {
          clearInterval(timer);
          void extractHanziiWithAllImages(targetWord).then((fullPayload) => {
            chrome.runtime.sendMessage({ type: 'ASS_SYNC_HANZII', payload: fullPayload }, (res) => {
              if (res?.ok) {
                chrome.runtime.sendMessage({ type: 'ASS_AUTO_SYNC_COMPLETE' });
              } else {
                chrome.runtime.sendMessage({ type: 'ASS_AUTO_SYNC_NEEDS_USER', reason: 'error' });
              }
            });
          });
          return true;
        }
      }

      if (Date.now() - startedAt >= maxWaitMs) {
        clearInterval(timer);
        chrome.runtime.sendMessage({ type: 'ASS_AUTO_SYNC_NEEDS_USER', reason: 'not_found' });
        return true;
      }
      return false;
    };

    const timer = setInterval(trySyncNow, 500);
    trySyncNow();
  });
})();
