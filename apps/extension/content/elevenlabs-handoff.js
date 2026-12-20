(() => {
  const ASS = window.__ASS__;
  if (!ASS) return;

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
      .replace(/\s+/g, ' ')
      .trim();
  }

  function readTextboxValue(target) {
    if (!target?.el) return '';
    return target.kind === 'textarea'
      ? target.el.value || ''
      : target.el.innerText || target.el.textContent || '';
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
      return normalizeText(readTextboxValue(target)) === normalizeText(text);
    }

    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);

      const inserted = document.execCommand('insertText', false, text);
      if (!inserted || normalizeText(readTextboxValue(target)) !== normalizeText(text)) {
        el.textContent = text;
        el.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: text,
          }),
        );
      }
      return normalizeText(readTextboxValue(target)) === normalizeText(text);
    } catch {
      return false;
    }
  }

  let checking = false;
  let unloading = false;
  let lastAppliedId = '';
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

  function scheduleGuardAndAck(id, text, initialBox) {
    clearWatchTimers();
    let acked = false;

    const verify = (shouldAck) => {
      if (unloading || lastAppliedId !== id || userEdited) return;
      const currentBox = findElevenLabsTextbox() || initialBox;
      if (!currentBox) return;

      if (normalizeText(readTextboxValue(currentBox)) !== normalizeText(text)) {
        fillElevenLabsTextbox(currentBox, text);
      }

      if (shouldAck && !acked && normalizeText(readTextboxValue(currentBox)) === normalizeText(text)) {
        acked = true;
        ackHandoff(id);
      }
    };

    watchTimers.push(setTimeout(() => verify(true), 400));
    watchTimers.push(setTimeout(() => verify(true), 1000));
    watchTimers.push(setTimeout(() => verify(true), 1800));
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
          userEdited = false;
          ASS.showToast('✓ Đã tự điền câu ví dụ từ AnkiSuperSupporter!', true);
          scheduleGuardAndAck(id, text, box);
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
      if (e.isTrusted) userEdited = true;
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

  setTimeout(checkAndFill, 500);
  window.addEventListener('focus', checkAndFill);
  window.addEventListener('hashchange', checkAndFill);
  document.addEventListener('visibilitychange', checkAndFill);
  setInterval(checkAndFill, 1200);
})();
