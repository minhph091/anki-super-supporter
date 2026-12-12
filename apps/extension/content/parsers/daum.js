(() => {
  const ASS = window.__ASS__;
  if (!ASS) return;
  const { cleanText, showToast, showSyncFab } = ASS;

  const extractCleanHanja = (raw) => {
    const matches = (raw || '').match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]+/g);
    return matches ? matches.join('') : '';
  };

  const expandKoreanPronunciation = (headword, rawPron) => {
    const inner = (rawPron || '')
      .trim()
      .replace(/^\[+|\]+$/g, '')
      .trim();
    if (!inner) return '';
    if (/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaffA-Za-z+_{}<>]/.test(inner)) return '';
    if (!/[\uac00-\ud7a3]/.test(inner)) return '';

    const hwSyllables = Array.from(
      (headword || '').replace(/\s+/g, '').replace(/[0-9¹²³⁴⁵⁶⁷⁸⁹⁰]+$/g, ''),
    );
    return inner
      .split(/[/,]/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((part) => {
        if (!part.includes('-')) return part;
        let idx = 0;
        let out = '';
        for (const ch of Array.from(part)) {
          if (ch === ':') {
            out += ':';
            continue;
          }
          if (ch === '-') {
            out += hwSyllables[idx] ?? '-';
            idx += 1;
          } else {
            out += ch;
            if (/[\uac00-\ud7a3]/.test(ch)) idx += 1;
          }
        }
        return out;
      })
      .join(' / ');
  };

  const stripSup = (raw) => cleanText(raw).replace(/[0-9¹²³⁴⁵⁶⁷⁸⁹⁰]+$/g, '').trim();

  function extractDaumFromDom() {
    const urlParams = new URLSearchParams(window.location.search);
    const queryWord = (urlParams.get('q') || '').trim();
    const dicParam = (urlParams.get('dic') || '').toLowerCase();
    const dictLabel =
      dicParam === 'vi'
        ? 'Daum 한-베 사전'
        : dicParam === 'eng'
          ? 'Daum 한-영 사전'
          : 'Daum 국어사전';

    const entries = [];
    const readings = [];
    let counter = 0;
    let detectedWord = '';

    const addReading = (headword, pron, hanja) => {
      if (!pron) return;
      if (readings.some((r) => r.reading === pron && (r.autoFields?.hanja || '') === hanja)) {
        return;
      }
      readings.push({
        id: `daum_ext_rd_${counter}`,
        headword,
        pos: '',
        reading: pron,
        label: '발음',
        ...(hanja ? { autoFields: { hanja } } : {}),
        sourceUrl: window.location.href,
      });
    };

    const detailTop = document.querySelector('.detail_top');
    if (detailTop && detailTop.querySelector('.txt_cleanword')) {
      const headword = stripSup(detailTop.querySelector('.txt_cleanword')?.textContent || '') || queryWord;
      detectedWord = headword;
      const hanja = extractCleanHanja(detailTop.querySelector('.txt_hanja')?.textContent || '');

      let pron = '';
      detailTop.querySelectorAll('.txt_pronounce').forEach((el) => {
        if (pron) return;
        const exp = expandKoreanPronunciation(headword, el.textContent || '');
        if (exp) pron = exp;
      });
      addReading(headword, pron, hanja);

      const pageExamples = [];
      document.querySelectorAll('.txt_ex').forEach((el) => {
        if (pageExamples.length >= 3) return;
        const ex = cleanText(el.textContent);
        if (ex && ex.length <= 160 && !pageExamples.includes(ex)) pageExamples.push(ex);
      });

      const senses = [];
      detailTop.querySelectorAll('.list_mean > li').forEach((li, idx) => {
        const def = cleanText(li.querySelector('.txt_mean')?.textContent || li.textContent)
          .replace(/^\d+\.\s*/, '')
          .trim();
        if (!def) return;
        senses.push({
          id: `daum_ext_s_${counter}_${idx}`,
          definition: def,
          examples: idx === 0 ? pageExamples : [],
        });
      });

      if (senses.length > 0) {
        entries.push({
          id: `daum_ext_entry_${counter++}`,
          sourceId: 'daum',
          sourceName: dictLabel,
          headword,
          pos: '',
          reading: pron || undefined,
          ...(hanja ? { autoFields: { hanja } } : {}),
          blocks: [{ id: `daum_ext_blk_${counter}`, senses }],
          sourceUrl: window.location.href,
        });
      }
    } else {
      const firstCard = document.querySelector('.card_word');
      if (firstCard) {
        firstCard.querySelectorAll('.cleanword_type, .search_type').forEach((item) => {
          const link = item.querySelector('a.txt_cleansch, a.txt_searchword');
          if (!link) return;
          const clone = link.cloneNode(true);
          const sup = cleanText(clone.querySelector('sup')?.textContent || '');
          clone.querySelectorAll('sup').forEach((s) => s.remove());
          const baseHeadword = stripSup(clone.textContent || '');
          if (!baseHeadword) return;
          if (!detectedWord) detectedWord = baseHeadword;

          const hanja = extractCleanHanja(item.querySelector('.sub_txt, .txt_hanja')?.textContent || '');
          let pron = '';
          item.querySelectorAll('.txt_pronounce').forEach((el) => {
            if (pron) return;
            const exp = expandKoreanPronunciation(baseHeadword, el.textContent || '');
            if (exp) pron = exp;
          });
          addReading(baseHeadword, pron, hanja);

          const senses = [];
          item.querySelectorAll('.list_search > li').forEach((li, idx) => {
            const def = cleanText(li.querySelector('.txt_search')?.textContent || li.textContent)
              .replace(/^\d+\.\s*/, '')
              .trim();
            if (!def) return;
            senses.push({
              id: `daum_ext_s_${counter}_${idx}`,
              definition: def,
              examples: [],
            });
          });
          if (senses.length === 0) return;

          entries.push({
            id: `daum_ext_entry_${counter++}`,
            sourceId: 'daum',
            sourceName: dictLabel,
            headword: sup ? `${baseHeadword}${sup}` : baseHeadword,
            pos: '',
            reading: pron || undefined,
            ...(hanja ? { autoFields: { hanja } } : {}),
            blocks: [{ id: `daum_ext_blk_${counter}`, senses }],
            sourceUrl: window.location.href,
          });
        });
      }
    }

    const word = queryWord || detectedWord;
    return {
      lang: 'ko',
      word,
      primaryUrl: window.location.href,
      secondaryUrl: `https://dic.daum.net/search.do?q=${encodeURIComponent(word)}&dic=vi`,
      readings,
      entries,
    };
  }

  const payload = extractDaumFromDom();
  if (payload.entries.length > 0) {
    const firstHanja = payload.entries.find((e) => e.autoFields?.hanja)?.autoFields?.hanja;
    const hjTag = firstHanja ? ` [${firstHanja}]` : '';
    showSyncFab(`⟳ Đồng bộ Daum "${payload.word}"${hjTag} → Studio`, () => {
      const fresh = extractDaumFromDom();
      chrome.runtime.sendMessage({ type: 'ASS_SYNC_DAUM', payload: fresh }, (response) => {
        if (response?.ok) {
          showToast(
            `✓ Đã đồng bộ Daum "${fresh.word}" (${fresh.entries.length} mục từ) sang Studio!`,
            true,
          );
        } else {
          showToast(`✗ Không đồng bộ được (${response?.error || 'Server offline'})`, false);
        }
      });
    });
  }
})();
