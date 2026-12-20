(() => {
  const ASS = window.__ASS__;
  if (!ASS) return;

  function normalizeText(value) {
    return String(value ?? '')
      .replace(/\r\n/g, '\n')
      .replace(/\u00a0/g, ' ')
      .trim();
  }

  function findElevenLabsTextbox() {
    const textareas = Array.from(document.querySelectorAll('textarea')).filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width >= 180 && rect.height >= 50 && !el.disabled && !el.readOnly;
    });
    if (textareas.length > 0) {
      textareas.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return rb.width * rb.height - ra.width * ra.height;
      });
      return { kind: 'textarea', el: textareas[0] };
    }

    const editables = Array.from(
      document.querySelectorAll(
        '[contenteditable="true"][role="textbox"], .ProseMirror[contenteditable="true"], [data-lexical-editor="true"], [contenteditable="true"]',
      ),
    ).filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width >= 180 && rect.height >= 40;
    });
    if (editables.length > 0) {
      editables.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return rb.width * rb.height - ra.width * ra.height;
      });
      return { kind: 'contenteditable', el: editables[0] };
    }

    return null;
  }

  function readTextboxValue(target) {
    if (!target?.el) return '';
    if (target.kind === 'textarea') {
      return target.el.value ?? '';
    }
    return target.el.innerText ?? target.el.textContent ?? '';
  }

  function selectAllEditable(el) {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function fillElevenLabsTextbox(target, text) {
    const { kind, el } = target;
    const expected = normalizeText(text);
    el.focus();

    if (kind === 'textarea') {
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
      return normalizeText(readTextboxValue(target)) === expected;
    }

    try {
      selectAllEditable(el);
      document.execCommand('insertText', false, text);
      if (normalizeText(readTextboxValue(target)) === expected) {
        return true;
      }

      if (typeof DataTransfer === 'function' && typeof ClipboardEvent === 'function') {
        selectAllEditable(el);
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        const pasteEvt = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        el.dispatchEvent(pasteEvt);
        if (normalizeText(readTextboxValue(target)) === expected) {
          return true;
        }
      }

      el.textContent = text;
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        }),
      );
      return normalizeText(readTextboxValue(target)) === expected;
    } catch {
      return false;
    }
  }

  let checking = false;
  let isUnloading = false;
  let lastAckedId = '';
  let activeJob = null;

  function clearActiveJob() {
    if (activeJob?.timerId) {
      clearTimeout(activeJob.timerId);
    }
    activeJob = null;
  }

  function showFilledToast(label) {
    const targetLabel = label ? label.trim() : 'nội dung';
    ASS.showToast(`✓ Đã tự điền ${targetLabel} từ AnkiSuperSupporter!`, true);
  }

  function runJobStep(jobId) {
    if (isUnloading || !activeJob || activeJob.id !== jobId) return;
    activeJob.timerId = null;

    const box = findElevenLabsTextbox();
    if (!box) {
      activeJob.attempts += 1;
      if (activeJob.attempts < 20) {
        activeJob.timerId = setTimeout(() => runJobStep(jobId), 400);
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
      const filled = fillElevenLabsTextbox(box, activeJob.text);
      if (filled && normalizeText(readTextboxValue(box)) === expected) {
        if (!activeJob.toastShown) {
          activeJob.toastShown = true;
          showFilledToast(activeJob.label);
        }
        activeJob.stableCount = 1;
      }

      if (activeJob.attempts < 12) {
        activeJob.timerId = setTimeout(() => runJobStep(jobId), 450);
      } else {
        clearActiveJob();
      }
      return;
    }

    if (!activeJob.toastShown) {
      activeJob.toastShown = true;
      showFilledToast(activeJob.label);
    }

    activeJob.stableCount += 1;
    if (activeJob.stableCount >= 2) {
      const ackId = activeJob.id;
      lastAckedId = ackId;
      clearActiveJob();
      if (!isUnloading) {
        chrome.runtime.sendMessage({ type: 'ASS_ACK_ELEVENLABS_HANDOFF', id: ackId });
      }
      return;
    }

    // Wait briefly before ACKing to ensure the page is not mid-reload and ElevenLabs
    // hydration did not overwrite the textbox with a previously saved draft.
    activeJob.timerId = setTimeout(() => runJobStep(jobId), 550);
  }

  function scheduleApply(id, text, label) {
    if (isUnloading || !id || !text || id === lastAckedId) return;
    if (activeJob && activeJob.id === id) return;
    clearActiveJob();
    activeJob = {
      id,
      text,
      label: label || '',
      attempts: 0,
      stableCount: 0,
      toastShown: false,
      timerId: null,
    };
    runJobStep(id);
  }

  const checkAndFill = () => {
    if (checking || isUnloading || document.visibilityState !== 'visible') return;
    checking = true;

    chrome.runtime.sendMessage({ type: 'ASS_GET_ELEVENLABS_HANDOFF' }, (res) => {
      checking = false;
      if (isUnloading || chrome.runtime.lastError || !res?.ok || !res.data?.pending) return;

      const { id, text, label } = res.data;
      if (!text || id === lastAckedId) return;
      scheduleApply(id, text, label);
    });
  };

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'ASS_APPLY_ELEVENLABS_HANDOFF') {
      if (message.id && message.text) {
        scheduleApply(message.id, message.text, message.label);
      } else {
        checkAndFill();
      }
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });

  window.addEventListener('pagehide', () => {
    isUnloading = true;
    clearActiveJob();
  });
  window.addEventListener('beforeunload', () => {
    isUnloading = true;
    clearActiveJob();
  });

  setTimeout(checkAndFill, 500);
  window.addEventListener('focus', checkAndFill);
  document.addEventListener('visibilitychange', checkAndFill);
  setInterval(checkAndFill, 1200);
})();
