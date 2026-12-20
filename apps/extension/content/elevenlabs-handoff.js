(() => {
  const runnerToken = `ass_el_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  window.__ASS_ELEVENLABS_HANDOFF_TOKEN__ = runnerToken;

  const isCurrentToken = () => window.__ASS_ELEVENLABS_HANDOFF_TOKEN__ === runnerToken;
  const showToast = (msg, ok = true) => {
    window.__ASS__?.showToast?.(msg, ok);
  };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isElevenLabsTtsPage() {
    const path = (window.location.pathname || '').toLowerCase();
    return path.includes('speech-synthesis') || path.includes('text-to-speech');
  }

  function isElementVisiblyEditable(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[aria-hidden="true"], [inert], [hidden]')) return false;
    const style = window.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      parseFloat(style.opacity || '1') < 0.05 ||
      style.pointerEvents === 'none'
    ) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width >= 180 && rect.height >= 36;
  }

  function findElevenLabsTextbox() {
    const candidates = [];

    for (const el of document.querySelectorAll('textarea')) {
      if (el.disabled || el.readOnly || !isElementVisiblyEditable(el)) continue;
      const rect = el.getBoundingClientRect();
      const area = rect.width * rect.height;
      candidates.push({ kind: 'textarea', el, score: area });
    }

    const editableSelector =
      '[contenteditable="true"][role="textbox"], .ProseMirror[contenteditable="true"], [data-lexical-editor="true"], [contenteditable="true"], [contenteditable="plaintext-only"]';
    for (const el of document.querySelectorAll(editableSelector)) {
      if (!el.isContentEditable || !isElementVisiblyEditable(el)) continue;
      // Ignore nested editable child nodes; keep only outermost editable root
      if (
        el.parentElement?.closest(
          '[contenteditable="true"], [contenteditable="plaintext-only"]',
        )
      ) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      const area = rect.width * rect.height;
      const isPrimaryRichEditor =
        el.getAttribute('role') === 'textbox' ||
        el.classList.contains('ProseMirror') ||
        el.hasAttribute('data-lexical-editor');
      candidates.push({
        kind: 'contenteditable',
        el,
        score: area * (isPrimaryRichEditor ? 1.25 : 1),
      });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    return { kind: candidates[0].kind, el: candidates[0].el };
  }

  function normalizeForCompare(str) {
    return String(str || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function readTextboxText(target) {
    if (!target?.el || !target.el.isConnected) return '';
    if (target.kind === 'textarea') {
      return target.el.value || '';
    }
    return target.el.innerText ?? target.el.textContent ?? '';
  }

  function hasExpectedText(target, expectedText) {
    return normalizeForCompare(readTextboxText(target)) === normalizeForCompare(expectedText);
  }

  function isFocusedInside(el) {
    const active = document.activeElement;
    return Boolean(active && (active === el || el.contains(active)));
  }

  async function selectAllInEditable(el) {
    el.focus();
    await sleep(15);

    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    if (document.hasFocus() && isFocusedInside(el)) {
      try {
        document.execCommand('selectAll', false);
        if (sel && sel.anchorNode && !el.contains(sel.anchorNode)) {
          const range = document.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      } catch {
        // ignore
      }
    }

    // Give ProseMirror / Tiptap / Lexical async `selectionchange` listener time to sync internal state
    await sleep(45);
  }

  async function clearEditableContents(target) {
    const { el } = target;
    if (!normalizeForCompare(readTextboxText(target))) return;

    await selectAllInEditable(el);

    if (document.hasFocus() && isFocusedInside(el)) {
      try {
        document.execCommand('delete', false);
      } catch {
        // ignore
      }
      await sleep(35);
    }

    if (normalizeForCompare(readTextboxText(target))) {
      await selectAllInEditable(el);
      try {
        el.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'deleteContentBackward',
          }),
        );
      } catch {
        // ignore
      }
      await sleep(35);
    }
  }

  let isProgrammaticFill = false;

  async function fillElevenLabsTextbox(target, text) {
    const { kind, el } = target;
    if (!el || !el.isConnected) return false;

    if (hasExpectedText(target, text)) {
      await sleep(60);
      const latest = findElevenLabsTextbox() || target;
      return hasExpectedText(latest, text);
    }

    isProgrammaticFill = true;
    try {
      if (kind === 'textarea') {
        el.focus();
        const prevValue = el.value;
        const nativeSetter = Object.getOwnPropertyDescriptor(
          window.HTMLTextAreaElement.prototype,
          'value',
        )?.set;
        if (nativeSetter) {
          nativeSetter.call(el, text);
        } else {
          el.value = text;
        }
        const tracker = el._valueTracker;
        if (tracker && typeof tracker.setValue === 'function') {
          tracker.setValue(prevValue === text ? '' : prevValue);
        }
        el.setSelectionRange?.(text.length, text.length);
        try {
          el.dispatchEvent(
            new InputEvent('beforeinput', {
              bubbles: true,
              cancelable: true,
              inputType: 'insertReplacementText',
              data: text,
            }),
          );
        } catch {
          // ignore
        }
        el.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            cancelable: false,
            inputType: 'insertText',
            data: text,
          }),
        );
        el.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(75);
        const latest = findElevenLabsTextbox() || target;
        return hasExpectedText(latest, text);
      }

      // Rich contenteditable (ProseMirror / Tiptap / Lexical)
      // Strategy 1: Clear old content + synthetic ClipboardEvent('paste') so ProseMirror/Lexical commits real state
      await clearEditableContents(target);
      if (normalizeForCompare(readTextboxText(target))) {
        await selectAllInEditable(el);
      } else {
        el.focus();
        await sleep(15);
      }

      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        const pasteEvt = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        el.dispatchEvent(pasteEvt);
      } catch {
        // ignore if ClipboardEvent constructor rejects clipboardData
      }
      await sleep(70);
      if (hasExpectedText(target, text)) {
        await sleep(85);
        const latest = findElevenLabsTextbox() || target;
        if (hasExpectedText(latest, text)) return true;
      }

      // Strategy 2: Native execCommand('insertText') after synced selection & clear
      await clearEditableContents(target);
      if (normalizeForCompare(readTextboxText(target))) {
        await selectAllInEditable(el);
      } else {
        el.focus();
        await sleep(15);
      }

      try {
        document.execCommand('insertText', false, text);
      } catch {
        // ignore
      }
      await sleep(70);
      if (hasExpectedText(target, text)) {
        await sleep(85);
        const latest = findElevenLabsTextbox() || target;
        if (hasExpectedText(latest, text)) return true;
      }

      // Strategy 3: Modern `beforeinput` with `insertFromPaste` + DataTransfer (Lexical fallback)
      await clearEditableContents(target);
      if (normalizeForCompare(readTextboxText(target))) {
        await selectAllInEditable(el);
      } else {
        el.focus();
        await sleep(15);
      }

      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        el.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertFromPaste',
            data: text,
            dataTransfer: dt,
          }),
        );
      } catch {
        // ignore
      }
      await sleep(70);
      if (hasExpectedText(target, text)) {
        await sleep(85);
        const latest = findElevenLabsTextbox() || target;
        if (hasExpectedText(latest, text)) return true;
      }

      return false;
    } catch {
      return false;
    } finally {
      isProgrammaticFill = false;
    }
  }

  function requestHandoffFromBackground() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'ASS_GET_ELEVENLABS_HANDOFF' }, (res) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(res || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  const STABILIZE_AFTER_READY_MS = 3200;
  const MAX_STABILIZE_MS = 7500;
  const WIN_FOCUS_WAIT_MS = 1800;

  let busy = false;
  let pendingRecheck = false;
  let pendingSkipServerFetch = false;
  let isUnloading = false;
  let retryTimer = null;
  let activeHandoff = null;
  const completedIds = new Set();
  const toastedIds = new Set();

  function clearRetryTimer() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleCheck(delayMs, skipServerFetch = false) {
    if (!isCurrentToken() || isUnloading) return;
    clearRetryTimer();
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void runCheck({ skipServerFetch });
    }, delayMs);
  }

  function acceptIncomingHandoff(id, text) {
    const cleanId = String(id || '').trim();
    const cleanText = String(text || '').trim();
    if (!cleanId || !cleanText || completedIds.has(cleanId)) return false;

    if (!activeHandoff || activeHandoff.id !== cleanId) {
      activeHandoff = {
        id: cleanId,
        text: cleanText,
        firstSeenAt: Date.now(),
        firstFilledAt: 0,
        userEditedAfterFill: false,
      };
      return true;
    }

    activeHandoff.text = cleanText;
    return false;
  }

  function finalizeHandoff(id) {
    if (!id || completedIds.has(id) || isUnloading) return;
    completedIds.add(id);
    if (activeHandoff?.id === id) {
      activeHandoff = null;
    }
    clearRetryTimer();
    try {
      chrome.runtime.sendMessage({ type: 'ASS_ACK_ELEVENLABS_HANDOFF', id }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      // ignore
    }
  }

  async function runCheck({ skipServerFetch = false } = {}) {
    if (!isCurrentToken() || isUnloading) return;
    if (document.visibilityState !== 'visible' || !isElevenLabsTtsPage()) return;

    if (busy) {
      pendingRecheck = true;
      if (skipServerFetch) pendingSkipServerFetch = true;
      return;
    }

    busy = true;
    try {
      if (!skipServerFetch) {
        const res = await requestHandoffFromBackground();
        if (!isCurrentToken() || isUnloading) return;

        if (res?.ok) {
          if (res.data?.pending && res.data.id && res.data.text) {
            acceptIncomingHandoff(res.data.id, res.data.text);
          } else if (!res.data?.pending && activeHandoff && activeHandoff.firstFilledAt === 0) {
            activeHandoff = null;
            return;
          }
        }
      }

      const handoff = activeHandoff;
      if (!handoff || completedIds.has(handoff.id) || isUnloading) return;

      if (handoff.userEditedAfterFill && handoff.firstFilledAt > 0) {
        finalizeHandoff(handoff.id);
        return;
      }

      const box = findElevenLabsTextbox();
      if (!box) {
        scheduleCheck(350);
        return;
      }

      if (!hasExpectedText(box, handoff.text)) {
        // On Windows 10, tab visibility often flips to 'visible' slightly before Win32 focus lands on the renderer.
        // Waiting briefly for document.hasFocus() prevents unfocused execCommand failures on ProseMirror/Lexical.
        if (
          box.kind === 'contenteditable' &&
          !document.hasFocus() &&
          Date.now() - handoff.firstSeenAt < WIN_FOCUS_WAIT_MS
        ) {
          box.el.focus?.();
          scheduleCheck(150);
          return;
        }

        const filled = await fillElevenLabsTextbox(box, handoff.text);
        if (!isCurrentToken() || isUnloading || activeHandoff?.id !== handoff.id) return;

        if (handoff.userEditedAfterFill && handoff.firstFilledAt > 0) {
          finalizeHandoff(handoff.id);
          return;
        }

        if (!filled) {
          scheduleCheck(320);
          return;
        }
      }

      if (handoff.firstFilledAt === 0) {
        handoff.firstFilledAt = Date.now();
      }
      if (!toastedIds.has(handoff.id)) {
        toastedIds.add(handoff.id);
        showToast('✓ Đã tự điền nội dung mới nhất từ AnkiSuperSupporter!', true);
      }

      // Keep guarding through slow Win10 React hydration / ElevenLabs draft restoration before ACKing
      const elapsed = Date.now() - handoff.firstFilledAt;
      const readyAndStabilized =
        document.readyState === 'complete' && elapsed >= STABILIZE_AFTER_READY_MS;
      if (!readyAndStabilized && elapsed < MAX_STABILIZE_MS) {
        scheduleCheck(380);
        return;
      }

      const finalBox = findElevenLabsTextbox() || box;
      if (hasExpectedText(finalBox, handoff.text)) {
        finalizeHandoff(handoff.id);
      } else {
        scheduleCheck(250);
      }
    } finally {
      busy = false;
      if (pendingRecheck && !isUnloading && isCurrentToken()) {
        const skipFetch = pendingSkipServerFetch;
        pendingRecheck = false;
        pendingSkipServerFetch = false;
        scheduleCheck(25, skipFetch);
      }
    }
  }

  const onUnload = () => {
    isUnloading = true;
    clearRetryTimer();
  };

  const onUserEditGesture = (e) => {
    if (!e.isTrusted || isProgrammaticFill) return;
    const targetEl = e.target instanceof Element ? e.target : null;
    if (
      !targetEl ||
      !targetEl.closest(
        'textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"]',
      )
    ) {
      return;
    }
    if (
      e.type === 'keydown' &&
      [
        'Shift',
        'Control',
        'Alt',
        'Meta',
        'CapsLock',
        'NumLock',
        'ScrollLock',
        'Tab',
        'Escape',
      ].includes(e.key)
    ) {
      return;
    }
    if (activeHandoff && activeHandoff.firstFilledAt > 0) {
      activeHandoff.userEditedAfterFill = true;
      finalizeHandoff(activeHandoff.id);
    }
  };

  window.addEventListener('beforeunload', onUnload);
  window.addEventListener('pagehide', onUnload);
  document.addEventListener('keydown', onUserEditGesture, true);
  document.addEventListener('paste', onUserEditGesture, true);
  document.addEventListener('cut', onUserEditGesture, true);
  document.addEventListener('drop', onUserEditGesture, true);
  document.addEventListener('contextmenu', onUserEditGesture, true);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!isCurrentToken()) return false;
    if (msg?.type === 'ASS_APPLY_ELEVENLABS_HANDOFF' && msg.id && msg.text) {
      acceptIncomingHandoff(msg.id, msg.text);
      void runCheck({ skipServerFetch: true });
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });

  const triggerCheck = () => {
    if (!isCurrentToken() || isUnloading) return;
    void runCheck();
  };

  setTimeout(triggerCheck, 250);
  window.addEventListener('focus', triggerCheck);
  document.addEventListener('visibilitychange', triggerCheck);

  const pollTimer = setInterval(() => {
    if (!isCurrentToken()) {
      clearInterval(pollTimer);
      return;
    }
    triggerCheck();
  }, 1200);
})();
