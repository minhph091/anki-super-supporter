(() => {
  const showToast = (msg, ok = true) => {
    window.__ASS__?.showToast?.(msg, ok);
  };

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

  function normalizeText(str) {
    return String(str || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function hasText(target, expectedText) {
    const expected = normalizeText(expectedText);
    if (!expected) return true;
    if (!target?.el || !target.el.isConnected) return false;
    const actual = normalizeText(
      target.kind === 'textarea'
        ? target.el.value || ''
        : target.el.innerText || target.el.textContent || '',
    );
    return actual.includes(expected);
  }

  function fillElevenLabsTextbox(target, text) {
    const { kind, el } = target;
    el.focus();

    if (kind === 'textarea') {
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
      return true;
    }

    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);

      const inserted = document.execCommand('insertText', false, text);
      if (inserted) {
        return true;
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
      return hasText(target, text);
    } catch {
      return false;
    }
  }

  let checking = false;
  let unloading = false;
  let lastAppliedId = '';
  let lastFilledEl = null;
  let userEdited = false;
  let watchTimers = [];

  function clearWatchTimers() {
    for (const timerId of watchTimers) {
      clearTimeout(timerId);
    }
    watchTimers = [];
  }

  function ackHandoff(id) {
    try {
      chrome.runtime.sendMessage({ type: 'ASS_ACK_ELEVENLABS_HANDOFF', id });
    } catch {
      // ignore if extension context invalidated
    }
  }

  function watchAfterFill(id, text) {
    clearWatchTimers();
    let acked = false;

    const checkStillApplied = (canAck) => {
      if (unloading || lastAppliedId !== id || userEdited) return;
      const currentBox = findElevenLabsTextbox();
      if (!currentBox) return;

      if (currentBox.el !== lastFilledEl || !hasText(currentBox, text)) {
        if (fillElevenLabsTextbox(currentBox, text)) {
          lastFilledEl = currentBox.el;
        }
      }

      if (canAck && !acked && hasText(currentBox, text)) {
        acked = true;
        ackHandoff(id);
      }
    };

    watchTimers.push(setTimeout(() => checkStillApplied(false), 500));
    watchTimers.push(setTimeout(() => checkStillApplied(true), 1200));
    watchTimers.push(setTimeout(() => checkStillApplied(true), 2200));
    watchTimers.push(setTimeout(() => checkStillApplied(true), 3500));
  }

  const checkAndFill = () => {
    if (checking || unloading || document.visibilityState !== 'visible') return;
    checking = true;

    try {
      chrome.runtime.sendMessage({ type: 'ASS_GET_ELEVENLABS_HANDOFF' }, (res) => {
        checking = false;
        if (unloading || chrome.runtime.lastError || !res?.ok || !res.data?.pending) return;

        const { id, text } = res.data;
        if (!text || id === lastAppliedId) return;

        const box = findElevenLabsTextbox();
        if (!box) {
          setTimeout(checkAndFill, 500);
          return;
        }

        const filled = fillElevenLabsTextbox(box, text);
        if (filled) {
          lastAppliedId = id;
          lastFilledEl = box.el;
          userEdited = false;
          showToast('✓ Đã tự điền câu ví dụ từ AnkiSuperSupporter!', true);
          watchAfterFill(id, text);
        } else {
          setTimeout(checkAndFill, 500);
        }
      });
    } catch {
      checking = false;
    }
  };

  window.addEventListener(
    'keydown',
    (e) => {
      if (
        !e.isTrusted ||
        ['Shift', 'Control', 'Alt', 'Meta', 'Tab', 'Escape'].includes(e.key)
      ) {
        return;
      }
      userEdited = true;
      if (lastAppliedId) {
        ackHandoff(lastAppliedId);
      }
    },
    true,
  );
  window.addEventListener('beforeunload', () => {
    unloading = true;
    clearWatchTimers();
  });
  window.addEventListener('pagehide', () => {
    unloading = true;
    clearWatchTimers();
  });

  setTimeout(checkAndFill, 800);
  window.addEventListener('focus', checkAndFill);
  window.addEventListener('hashchange', checkAndFill);
  document.addEventListener('visibilitychange', checkAndFill);
  setInterval(checkAndFill, 1200);
})();
