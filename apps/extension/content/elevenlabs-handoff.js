(() => {
  const ASS = window.__ASS__;
  if (!ASS) return;

  const instanceToken = `ass_el_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  document.documentElement.dataset.assElevenlabsToken = instanceToken;

  function isCurrentInstance() {
    return document.documentElement.dataset.assElevenlabsToken === instanceToken;
  }

  function waitMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function normalizeText(value) {
    return String(value ?? '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\r\n/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isVisibleCandidate(el, minWidth, minHeight) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < minWidth || rect.height < minHeight) return false;
    if (
      rect.bottom <= 0 ||
      rect.right <= 0 ||
      rect.top >= window.innerHeight ||
      rect.left >= window.innerWidth
    ) {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      Number.parseFloat(style.opacity || '1') <= 0.05
    ) {
      return false;
    }
    return true;
  }

  function findElevenLabsTextbox() {
    const candidates = [];

    for (const el of document.querySelectorAll('textarea')) {
      if (el.disabled || el.readOnly) continue;
      if (!isVisibleCandidate(el, 180, 45)) continue;
      const rect = el.getBoundingClientRect();
      candidates.push({
        kind: 'textarea',
        el,
        area: rect.width * rect.height,
      });
    }

    const editableSelector =
      '[contenteditable="true"][role="textbox"], .ProseMirror[contenteditable="true"], [data-lexical-editor="true"], [data-slate-editor="true"], [contenteditable="true"]';
    const seen = new Set();
    for (const el of document.querySelectorAll(editableSelector)) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.parentElement?.closest('[contenteditable="true"]')) continue;
      if (!isVisibleCandidate(el, 180, 40)) continue;
      const rect = el.getBoundingClientRect();
      candidates.push({
        kind: 'contenteditable',
        el,
        area: rect.width * rect.height,
      });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.area - a.area);
    return { kind: candidates[0].kind, el: candidates[0].el };
  }

  function readTextboxValue(target) {
    if (!target?.el) return '';
    if (target.kind === 'textarea') {
      return target.el.value ?? '';
    }
    return target.el.innerText ?? target.el.textContent ?? '';
  }

  function collectTextNodes(root) {
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      nodes.push(node);
      node = walker.nextNode();
    }
    return nodes;
  }

  async function selectAllInEditable(el) {
    el.focus();
    const sel = window.getSelection();
    if (sel) {
      const textNodes = collectTextNodes(el);
      if (textNodes.length > 0) {
        const caret = document.createRange();
        caret.setStart(textNodes[0], 0);
        caret.collapse(true);
        sel.removeAllRanges();
        sel.addRange(caret);
      } else {
        const caret = document.createRange();
        caret.selectNodeContents(el);
        caret.collapse(true);
        sel.removeAllRanges();
        sel.addRange(caret);
      }
    }

    try {
      document.execCommand('selectAll', false, null);
    } catch {
      // ignore if selectAll unsupported
    }

    const existingNorm = normalizeText(el.innerText ?? el.textContent ?? '');
    const selectedNorm = normalizeText(sel ? sel.toString() : '');
    if (sel && existingNorm && selectedNorm !== existingNorm) {
      const textNodes = collectTextNodes(el);
      if (textNodes.length > 0) {
        const first = textNodes[0];
        const last = textNodes[textNodes.length - 1];
        const range = document.createRange();
        range.setStart(first, 0);
        range.setEnd(last, (last.nodeValue || '').length);
        sel.removeAllRanges();
        sel.addRange(range);
      } else {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }

    // Wait one tick/frame so Chrome fires async `selectionchange` and editors
    // like Lexical / ProseMirror / TipTap update their internal selection state.
    await waitMs(45);
  }

  function isManagedVirtualEditor(el) {
    return (
      el.classList.contains('ProseMirror') ||
      el.hasAttribute('data-lexical-editor') ||
      el.hasAttribute('data-slate-editor') ||
      Boolean(el.closest('.ProseMirror, [data-lexical-editor], [data-slate-editor]'))
    );
  }

  async function fillElevenLabsTextboxAsync(target, text) {
    const { kind, el } = target;
    const expected = normalizeText(text);
    if (!el || !el.isConnected) return false;

    if (kind === 'textarea') {
      el.focus();
      el.select();
      try {
        document.execCommand('insertText', false, text);
      } catch {
        // fallback below
      }

      if (normalizeText(readTextboxValue(target)) !== expected) {
        const prevValue = el.value;
        const tracker = el._valueTracker;
        if (tracker && typeof tracker.setValue === 'function') {
          tracker.setValue(prevValue === text ? '' : prevValue);
        }

        const nativeSetter = Object.getOwnPropertyDescriptor(
          window.HTMLTextAreaElement.prototype,
          'value',
        )?.set;
        if (nativeSetter) {
          nativeSetter.call(el, text);
        } else {
          el.value = text;
        }

        el.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: text,
          }),
        );
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }

      await waitMs(25);
      return normalizeText(readTextboxValue(target)) === expected;
    }

    try {
      // Strategy 1: Select all -> wait for selectionchange -> native insertText
      await selectAllInEditable(el);
      try {
        document.execCommand('insertText', false, text);
      } catch {
        // fallback below
      }
      await waitMs(40);
      if (normalizeText(readTextboxValue(target)) === expected) {
        return true;
      }

      // Strategy 2: Explicitly delete selected old text -> synthetic paste / insertText
      await selectAllInEditable(el);
      try {
        document.execCommand('delete', false, null);
      } catch {
        // ignore
      }
      await waitMs(25);

      if (normalizeText(readTextboxValue(target)) !== '') {
        await selectAllInEditable(el);
        el.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'deleteContentBackward',
          }),
        );
        await waitMs(25);
      }

      if (typeof DataTransfer === 'function' && typeof ClipboardEvent === 'function') {
        if (normalizeText(readTextboxValue(target)) !== '') {
          await selectAllInEditable(el);
        } else {
          el.focus();
        }
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        const pasteEvt = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        el.dispatchEvent(pasteEvt);
        await waitMs(45);
        if (normalizeText(readTextboxValue(target)) === expected) {
          return true;
        }
      }

      if (normalizeText(readTextboxValue(target)) === '') {
        el.focus();
        try {
          document.execCommand('insertText', false, text);
        } catch {
          // ignore
        }
        await waitMs(40);
        if (normalizeText(readTextboxValue(target)) === expected) {
          return true;
        }
      }

      // Strategy 3: beforeinput insertFromPaste / insertReplacementText
      await selectAllInEditable(el);
      if (typeof DataTransfer === 'function') {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        el.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertFromPaste',
            dataTransfer: dt,
          }),
        );
        await waitMs(45);
        if (normalizeText(readTextboxValue(target)) === expected) {
          return true;
        }
      }

      await selectAllInEditable(el);
      el.dispatchEvent(
        new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertReplacementText',
          data: text,
        }),
      );
      await waitMs(45);
      if (normalizeText(readTextboxValue(target)) === expected) {
        return true;
      }

      // Strategy 4: Fallback only for plain unmanaged contenteditable
      if (!isManagedVirtualEditor(el)) {
        el.textContent = text;
        el.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: text,
          }),
        );
        await waitMs(30);
        return normalizeText(readTextboxValue(target)) === expected;
      }

      return false;
    } catch {
      return false;
    }
  }

  let checking = false;
  let isUnloading = false;
  let isFilling = false;
  const appliedIds = new Set();
  let activeJob = null;

  function clearActiveJob() {
    if (activeJob?.timerId) {
      clearTimeout(activeJob.timerId);
    }
    activeJob = null;
  }

  function ackHandoff(id) {
    if (!id || isUnloading) return;
    appliedIds.add(id);
    try {
      chrome.runtime.sendMessage({ type: 'ASS_ACK_ELEVENLABS_HANDOFF', id });
    } catch {
      // ignore extension context errors
    }
  }

  function showFilledToast(label) {
    const targetLabel = label ? label.trim() : 'nội dung';
    ASS.showToast(`✓ Đã tự điền ${targetLabel} từ AnkiSuperSupporter!`, true);
  }

  async function runJobStep(jobId) {
    if (!isCurrentInstance() || isUnloading || !activeJob || activeJob.id !== jobId) return;
    if (isFilling) {
      activeJob.timerId = setTimeout(() => void runJobStep(jobId), 120);
      return;
    }
    activeJob.timerId = null;

    const box = findElevenLabsTextbox();
    if (!box) {
      activeJob.attempts += 1;
      if (activeJob.attempts < 25) {
        activeJob.timerId = setTimeout(() => void runJobStep(jobId), 400);
      } else {
        clearActiveJob();
      }
      return;
    }

    const expected = normalizeText(activeJob.text);
    const current = normalizeText(readTextboxValue(box));

    if (current !== expected) {
      activeJob.stableCount = 0;
      activeJob.attempts += 1;
      isFilling = true;
      let filled = false;
      try {
        filled = await fillElevenLabsTextboxAsync(box, activeJob.text);
      } finally {
        isFilling = false;
      }

      if (!isCurrentInstance() || isUnloading || !activeJob || activeJob.id !== jobId) return;

      if (filled && normalizeText(readTextboxValue(box)) === expected) {
        activeJob.filledOnce = true;
        activeJob.stableCount = 1;
        if (!activeJob.toastShown) {
          activeJob.toastShown = true;
          showFilledToast(activeJob.label);
        }
      }

      if (activeJob.attempts < 14) {
        activeJob.timerId = setTimeout(() => void runJobStep(jobId), 400);
      } else {
        clearActiveJob();
      }
      return;
    }

    activeJob.filledOnce = true;
    if (!activeJob.toastShown) {
      activeJob.toastShown = true;
      showFilledToast(activeJob.label);
    }

    activeJob.stableCount += 1;
    if (activeJob.stableCount >= 2 && !activeJob.acked) {
      activeJob.acked = true;
      ackHandoff(activeJob.id);
    }

    // Keep guarding briefly (~3.2s total) against delayed ElevenLabs hydration restoring old draft
    if (activeJob.stableCount >= 8) {
      appliedIds.add(activeJob.id);
      clearActiveJob();
      return;
    }

    activeJob.timerId = setTimeout(() => void runJobStep(jobId), 400);
  }

  function scheduleApply(id, text, label) {
    if (!isCurrentInstance() || isUnloading || !id || !text) return;
    if (appliedIds.has(id)) return;
    if (activeJob && activeJob.id === id) return;
    clearActiveJob();
    activeJob = {
      id,
      text,
      label: label || '',
      attempts: 0,
      stableCount: 0,
      filledOnce: false,
      toastShown: false,
      acked: false,
      timerId: null,
    };
    void runJobStep(id);
  }

  const checkAndFill = () => {
    if (!isCurrentInstance()) {
      cleanupInstance();
      return;
    }
    if (checking || isUnloading || document.visibilityState !== 'visible') return;
    checking = true;

    try {
      chrome.runtime.sendMessage({ type: 'ASS_GET_ELEVENLABS_HANDOFF' }, (res) => {
        checking = false;
        if (!isCurrentInstance() || isUnloading) return;
        if (chrome.runtime.lastError || !res?.ok || !res.data?.pending) return;

        const { id, text, label } = res.data;
        if (!id || !text || appliedIds.has(id)) return;
        scheduleApply(id, text, label);
      });
    } catch {
      checking = false;
    }
  };

  const onRuntimeMessage = (message, _sender, sendResponse) => {
    if (!isCurrentInstance()) return false;
    if (message?.type === 'ASS_APPLY_ELEVENLABS_HANDOFF') {
      if (message.id && message.text) {
        appliedIds.delete(message.id);
        scheduleApply(message.id, message.text, message.label);
      } else {
        checkAndFill();
      }
      sendResponse({ ok: true });
      return true;
    }
    return false;
  };

  const onTrustedUserEdit = (event) => {
    if (!event.isTrusted || !activeJob?.filledOnce) return;
    if (event.type === 'keydown') {
      const k = event.key;
      if (k === 'Control' || k === 'Shift' || k === 'Alt' || k === 'Meta' || k === 'Tab') {
        return;
      }
    }
    if (event.type === 'pointerdown') {
      const box = findElevenLabsTextbox();
      if (!box?.el || !box.el.contains(event.target)) return;
    }
    if (!activeJob.acked) {
      activeJob.acked = true;
      ackHandoff(activeJob.id);
    } else {
      appliedIds.add(activeJob.id);
    }
    clearActiveJob();
  };

  const onPageUnload = () => {
    isUnloading = true;
    clearActiveJob();
  };

  chrome.runtime.onMessage.addListener(onRuntimeMessage);
  window.addEventListener('focus', checkAndFill);
  document.addEventListener('visibilitychange', checkAndFill);
  window.addEventListener('keydown', onTrustedUserEdit, true);
  window.addEventListener('paste', onTrustedUserEdit, true);
  window.addEventListener('pointerdown', onTrustedUserEdit, true);
  window.addEventListener('pagehide', onPageUnload);
  window.addEventListener('beforeunload', onPageUnload);

  const pollTimerId = setInterval(checkAndFill, 1200);
  setTimeout(checkAndFill, 400);

  function cleanupInstance() {
    clearInterval(pollTimerId);
    clearActiveJob();
    window.removeEventListener('focus', checkAndFill);
    document.removeEventListener('visibilitychange', checkAndFill);
    window.removeEventListener('keydown', onTrustedUserEdit, true);
    window.removeEventListener('paste', onTrustedUserEdit, true);
    window.removeEventListener('pointerdown', onTrustedUserEdit, true);
    window.removeEventListener('pagehide', onPageUnload);
    window.removeEventListener('beforeunload', onPageUnload);
    try {
      chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    } catch {
      // ignore
    }
  }
})();
