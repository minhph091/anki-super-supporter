(() => {
  const ASS = window.__ASS__;
  if (!ASS) return;
  const { cleanText, showToast, showSyncFab } = ASS;

  function extractWeblioFromDom() {
    const cleanReading = (raw) =>
      (raw || '')
        .replace(/〔[^〕]*〕/g, '')
        .replace(/（[^）]*）/g, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/[・‐\-‐\s　]/g, '')
        .trim();

    const dictNames = {
      Sgkdj: 'デジタル大辞泉',
      Jtnhj: '実用日本語表現辞典',
      Wdj: 'Weblio国語辞典',
      NetDicBody: '三省堂 大辞林',
      Jajcw: 'Wiktionary日本語',
      Wnryj: 'Weblio日本語例文用例辞書',
      Nchgj: '難読語・季語辞典',
      Knjjn: '漢字辞典',
      Ingdj: '隠語大辞典',
      Jjabc: '時事用語のABC',
      Jmayh: '気象庁 予報用語',
    };

    const skipClasses = new Set(['Wkpja', 'Wkpkm', 'Tssmj', 'trnsMdlBxDsc']);
    const skipTitles = new Set(['ウィキペディア', 'ウィキペディア小見出し辞書', '短編小説作品名辞典']);
    const noiseSelector =
      'script, style, noscript, iframe, ins, .flex-rectangle-ads-frame, .ad-blank, .wnryjNotice, .jajcwLastMd, .ass-pick-def-btn';

    const getPrevPbarTitle = (wrp) => {
      let cur = wrp.previousElementSibling;
      while (cur) {
        if (cur.classList && cur.classList.contains('pbarT')) {
          const tl = cur.querySelector('.pbarTL');
          return cleanText((tl || cur).textContent);
        }
        cur = cur.previousElementSibling;
      }
      return '';
    };

    const collectGenericBlocks = (root) => {
      const blocks = [];
      let inlineBuf = '';
      const flush = () => {
        const t = cleanText(inlineBuf);
        inlineBuf = '';
        if (t) blocks.push(t);
      };
      root.childNodes.forEach((node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          inlineBuf += node.nodeValue || '';
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.tagName.toLowerCase();
        if (tag === 'br') {
          flush();
          return;
        }
        if (
          ['a', 'span', 'b', 'strong', 'i', 'em', 'ruby', 'sub', 'sup', 'font', 'small'].includes(tag)
        ) {
          inlineBuf += node.textContent || '';
          return;
        }
        flush();
        if (tag === 'dl') {
          let currentDt = '';
          Array.from(node.children).forEach((child) => {
            const cTag = child.tagName.toLowerCase();
            const txt = cleanText(child.textContent);
            if (!txt) return;
            if (cTag === 'dt') {
              if (currentDt) blocks.push(currentDt);
              currentDt = txt;
            } else if (cTag === 'dd') {
              blocks.push(currentDt ? `${currentDt} ${txt}` : txt);
              currentDt = '';
            }
          });
          if (currentDt) blocks.push(currentDt);
          return;
        }
        if (tag === 'ul' || tag === 'ol') {
          node.querySelectorAll(':scope > li').forEach((li) => {
            const txt = cleanText(li.textContent);
            if (txt) blocks.push(txt);
          });
          return;
        }
        if (tag === 'table') {
          const lis = node.querySelectorAll('li');
          if (lis.length > 0) {
            lis.forEach((li) => {
              const txt = cleanText(li.textContent);
              if (txt) blocks.push(txt);
            });
          } else {
            node.querySelectorAll('tr').forEach((tr) => {
              const txt = cleanText(tr.textContent);
              if (txt) blocks.push(txt);
            });
          }
          return;
        }
        if (/^h[1-6]$/.test(tag)) {
          const heading = cleanText(node.textContent);
          if (heading) blocks.push(`【${heading}】`);
          return;
        }
        if (['p', 'div', 'section', 'article', 'blockquote'].includes(tag)) {
          blocks.push(...collectGenericBlocks(node));
          return;
        }
        const fallbackTxt = cleanText(node.textContent);
        if (fallbackTxt) blocks.push(fallbackTxt);
      });
      flush();
      return blocks;
    };

    const entries = [];
    const readings = [];
    let detectedWord = '';
    let counter = 0;

    document.querySelectorAll('.kijiWrp').forEach((wrp) => {
      const kiji = wrp.querySelector(':scope > .kiji');
      if (!kiji) return;
      const pbarTitle = getPrevPbarTitle(wrp);
      if (pbarTitle && skipTitles.has(pbarTitle)) return;

      kiji.querySelectorAll(':scope > h2.midashigo').forEach((h2) => {
        const nextEl = h2.nextElementSibling;
        if (!nextEl || nextEl.tagName === 'HR' || nextEl.tagName === 'H2') return;
        const dictClass = (nextEl.className || '').trim().split(/\s+/)[0] || '';
        if (skipClasses.has(dictClass)) return;
        const sourceName = pbarTitle || dictNames[dictClass];
        if (!sourceName) return;

        const headword =
          (h2.getAttribute('title') || '').trim() ||
          cleanText(h2.textContent).replace(/.*【([^】]+)】.*/, '$1') ||
          cleanText(h2.textContent);
        if (headword && !detectedWord) detectedWord = headword;

        let reading = '';
        let pos = '';
        const senses = [];

        if (dictClass === 'Sgkdj') {
          nextEl.querySelectorAll('p').forEach((p, idx) => {
            const txt = cleanText(p.textContent);
            if (!txt) return;
            const rMatch = txt.match(/^読み方[：:]\s*(.+)$/);
            if (rMatch) {
              const first = cleanReading(rMatch[1].split(/[、,／/]/)[0]);
              if (first && !reading) reading = first;
              return;
            }
            if (/^(\[補説\]|\[派生\]|\[下接句\]|\[下接語\]|\[類語\]|\[用法\]|\[可能\]|出典[:：]|別表記[:：])/.test(txt)) {
              return;
            }
            const hinshi = p.querySelector('.hinshi');
            if (hinshi) {
              const rawHinshi = cleanText(hinshi.textContent).replace(/^［|］$/g, '');
              if (rawHinshi && !pos) pos = rawHinshi;
              if (/^［/.test(txt) && !/^[１-９0-9]/.test(txt)) {
                const withoutMeta = txt
                  .replace(/［[^］]*］/g, '')
                  .replace(/（[^）]*）/g, '')
                  .replace(/\([^)]*\)/g, '')
                  .replace(/《[^》]*》/g, '')
                  .trim();
                const isClassical =
                  txt.includes('［文］') && withoutMeta.length <= 12 && !/[。、「⇒→]/.test(withoutMeta);
                if (!withoutMeta || isClassical) return;
              }
            }
            const defText = txt.replace(/^[１-９0-9]{1,2}\s+/, '').trim();
            if (defText && defText.length > 1) {
              senses.push({
                id: `weblio_ext_${counter}_${idx}`,
                definition: defText,
                examples: [],
              });
            }
          });
        } else {
          const cloned = nextEl.cloneNode(true);
          cloned.querySelectorAll(noiseSelector).forEach((el) => el.remove());
          const rawBlocks =
            cloned.tagName === 'OL' || cloned.tagName === 'UL'
              ? Array.from(cloned.querySelectorAll(':scope > li'))
                  .map((li) => cleanText(li.textContent))
                  .filter(Boolean)
              : collectGenericBlocks(cloned);

          let pendingHeading = '';
          rawBlocks.forEach((txt, idx) => {
            if (!txt || txt.length < 2) return;
            const rMatch = txt.match(/^読み方[：:]\s*(.+)$/);
            if (rMatch) {
              const first = cleanReading(rMatch[1].split(/[、,／/]/)[0]);
              if (first && !reading) reading = first;
              return;
            }
            if (/^(別表記[：:]|出典[：:]|関連語[：:]|広告|PR\b)/.test(txt)) return;
            if (/^【[^】]+】$/.test(txt)) {
              pendingHeading = txt;
              return;
            }
            const definition = pendingHeading ? `${pendingHeading} ${txt}` : txt;
            pendingHeading = '';
            if (!senses.some((s) => s.definition === definition)) {
              senses.push({
                id: `weblio_ext_${counter}_${idx}`,
                definition,
                examples: [],
              });
            }
          });
        }

        if (!reading) {
          const before = cleanText(h2.textContent).split('【')[0];
          const cand = cleanReading(before);
          if (/^[\u3040-\u30ffー]+$/.test(cand)) reading = cand;
        }

        if (reading && !readings.some((r) => r.reading === reading)) {
          readings.push({
            id: `weblio_ext_rd_${counter}`,
            headword,
            pos,
            reading,
            label: '読み方',
            sourceUrl: window.location.href,
          });
        }

        if (senses.length > 0) {
          entries.push({
            id: `weblio_ext_entry_${counter++}`,
            sourceId: 'weblio',
            sourceName,
            headword,
            pos,
            reading: reading || undefined,
            blocks: [{ id: `weblio_ext_blk_${counter}`, senses }],
            sourceUrl: window.location.href,
          });
        }
      });
    });

    const word =
      detectedWord ||
      cleanText(document.querySelector('h1, h2.midashigo')?.getAttribute('title') || '');

    return {
      lang: 'ja',
      word,
      primaryUrl: window.location.href,
      secondaryUrl: `https://jisho.org/search/${encodeURIComponent(word)}`,
      readings,
      entries,
    };
  }

  const payload = extractWeblioFromDom();
  if (payload.entries.length > 0) {
    const rd = payload.readings[0]?.reading ? ` (${payload.readings[0].reading})` : '';
    showSyncFab(`⟳ Đồng bộ Weblio "${payload.word}"${rd} → Studio`, () => {
      const fresh = extractWeblioFromDom();
      chrome.runtime.sendMessage({ type: 'ASS_SYNC_WEBLIO', payload: fresh }, (response) => {
        if (response?.ok) {
          showToast(
            `✓ Đã đồng bộ Weblio "${fresh.word}" (${fresh.entries.length} mục từ) sang Studio!`,
            true,
          );
        } else {
          showToast(`✗ Không đồng bộ được (${response?.error || 'Server offline'})`, false);
        }
      });
    });
  }
})();
