import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  autoBoldTargetWordInExample,
  buildJapaneseFurigana,
  cleanTextForTts,
  createDefaultLanguageProfile,
  DEFAULT_EDGE_TTS_CONFIG,
  DEFAULT_ELEVENLABS_API_CONFIG,
  DEFAULT_ELEVENLABS_MODEL,
  DEFAULT_FIELD_VISIBILITY,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_SETTINGS,
  extractTypeAnswerFromExample,
  formatPosForAnki,
  formatPosWithGuideword,
  getLanguageDefinition,
  languageHasField,
  normalizePos,
  stripIpaSlashes,
  stripPosGuideword,
  type AppSettings,
  type AudioTake,
  type CambridgeDictMode,
  type DictionaryImageItem,
  type DictionaryLookupResponse,
  type DictionarySyncEvent,
  type DownloadsFilterMode,
  type InboxMessage,
  type LanguageCode,
  type TempImageMedia,
  type ToggleableFieldKey,
} from '@ass/shared';
import { api } from './lib/api';
import { useToast } from './hooks/useToast';
import { useDownloadsAudio } from './hooks/useDownloadsAudio';
import { useDictAutoSync } from './hooks/useDictAutoSync';
import { useSseInbox } from './hooks/useSseInbox';
import { useCardDraft } from './hooks/useCardDraft';
import { CardComposer } from './components/CardComposer';
import { CardPreviewModal } from './components/CardPreviewModal';
import { DictionaryViewer } from './components/DictionaryViewer';
import { GeminiExamplesModal } from './components/GeminiExamplesModal';
import { SettingsView, type SettingsSection } from './components/SettingsView';
import { StudioHeader, type AppTab } from './components/StudioHeader';
import { ToastBanner } from './components/ToastBanner';
import { StickyActionDock } from './components/StickyActionDock';

export function App() {
  const [tab, setTab] = useState<AppTab>('create');
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('anki');
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [ankiStatus, setAnkiStatus] = useState<{ connected: boolean; version?: number }>({
    connected: false,
  });
  const [ankiDecks, setAnkiDecks] = useState<string[]>([]);
  const [targetDeck, setTargetDeck] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [savingCard, setSavingCard] = useState(false);
  const wordInputRef = useRef<HTMLInputElement | null>(null);

  const { toast, showToast, dismissToast, flashField, triggerFieldFlash } = useToast();

  // Card draft & image state
  const draft = useCardDraft({
    enableGlobalPaste: tab !== 'settings',
    onNotify: showToast,
    onFlashField: triggerFieldFlash,
  });

  // Dictionary lookup state
  const [dictLoading, setDictLoading] = useState(false);
  const [fallbackLoading, setFallbackLoading] = useState(false);
  const [dictData, setDictData] = useState<DictionaryLookupResponse | null>(null);
  const [selectingDictImageUrl, setSelectingDictImageUrl] = useState<string | null>(null);
  const [selectedSenses, setSelectedSenses] = useState<
    Array<{ id: string; text: string; explanation?: string; pos?: string; guideword?: string }>
  >([]);

  // Word & Example TTS Audio takes state
  const [wordTakes, setWordTakes] = useState<AudioTake[]>([]);
  const [selectedWordTakeId, setSelectedWordTakeId] = useState<string | null>(null);
  const [wordAudioLoading, setWordAudioLoading] = useState(false);
  const [wordAudioError, setWordAudioError] = useState<string | null>(null);
  const [wordModelOverride, setWordModelOverride] = useState<string>('gpt-4o-mini-tts');
  const [wordSpeedOverride, setWordSpeedOverride] = useState(1.0);

  const [exampleTakes, setExampleTakes] = useState<AudioTake[]>([]);
  const [selectedExampleTakeId, setSelectedExampleTakeId] = useState<string | null>(null);
  const [exampleAudioLoading, setExampleAudioLoading] = useState(false);
  const [exampleAudioError, setExampleAudioError] = useState<string | null>(null);

  const lastAutoEdgeWordKeyRef = useRef<string>('');
  const lastAutoEdgeExampleKeyRef = useRef<string>('');
  const autoEdgeWordSeqRef = useRef(0);
  const autoEdgeExampleSeqRef = useRef(0);

  // Track which slot ("word" vs "example") recently clicked "Mở & Điền ElevenLabs"
  // so newly downloaded (and re-downloaded) files in a shared Downloads folder always
  // auto-select into the intended slot without leaking into the sibling slot.
  const lastElevenLabsIntentRef = useRef<{
    kind: 'word' | 'example';
    at: number;
  } | null>(null);
  const lastDownloadToastRef = useRef<{ filename: string; at: number } | null>(null);
  const syncDeleteWordRef = useRef<(id: string) => void>(() => {});
  const syncDeleteExampleRef = useRef<(id: string) => void>(() => {});

  const notifyNewDownloadFile = useCallback(
    (filename: string, kind: 'example' | 'word') => {
      const now = Date.now();
      const prev = lastDownloadToastRef.current;
      if (prev && prev.filename === filename && now - prev.at < 1600) {
        return;
      }
      lastDownloadToastRef.current = { filename, at: now };
      showToast(
        kind === 'word'
          ? `Phát hiện audio từ vựng mới: ${filename}`
          : `Phát hiện audio mới: ${filename}`,
        'info',
      );
    },
    [showToast],
  );

  const getWordAutoSelectPolicy = useCallback(
    (_newestFileId: string, isBrandNewFile: boolean): 'force' | 'if_empty' | 'skip' => {
      if (!isBrandNewFile) return 'skip';
      const intent = lastElevenLabsIntentRef.current;
      const isFreshIntent = Boolean(intent && Date.now() - intent.at < 5 * 60 * 1000);
      if (isFreshIntent && intent) {
        if (intent.kind === 'example') return 'skip';
        if (intent.kind === 'word') {
          intent.at = Date.now();
          return 'force';
        }
      }
      return 'if_empty';
    },
    [],
  );

  const getExampleAutoSelectPolicy = useCallback(
    (_newestFileId: string, isBrandNewFile: boolean): 'force' | 'if_empty' | 'skip' => {
      if (!isBrandNewFile) return 'skip';
      const intent = lastElevenLabsIntentRef.current;
      const isFreshIntent = Boolean(intent && Date.now() - intent.at < 5 * 60 * 1000);
      if (isFreshIntent && intent) {
        if (intent.kind === 'word') return 'skip';
        if (intent.kind === 'example') {
          intent.at = Date.now();
          return 'force';
        }
      }
      return 'skip';
    },
    [],
  );

  // Reusable download folder scanners
  const wordDownloads = useDownloadsAudio({
    kind: 'word',
    initialFilter: 'cambridge_audio',
    onNotify: showToast,
    onNewFileNotify: notifyNewDownloadFile,
    getAutoSelectPolicy: getWordAutoSelectPolicy,
    onFileDeleted: (id) => syncDeleteExampleRef.current(id),
  });
  const exampleDownloads = useDownloadsAudio({
    kind: 'example',
    initialFilter: 'elevenlabs_only',
    onNotify: showToast,
    onNewFileNotify: notifyNewDownloadFile,
    getAutoSelectPolicy: getExampleAutoSelectPolicy,
    onFileDeleted: (id) => syncDeleteWordRef.current(id),
  });

  const sharesSameDownloadsFolder = Boolean(
    settings.wordAudioSource === 'folder_scan' &&
      settings.exampleAudioSource === 'elevenlabs_downloads' &&
      wordDownloads.filter !== 'cambridge_audio' &&
      wordDownloads.dir.trim() &&
      exampleDownloads.dir.trim() &&
      wordDownloads.dir.trim().toLowerCase() === exampleDownloads.dir.trim().toLowerCase(),
  );

  syncDeleteWordRef.current = (id: string) => {
    if (sharesSameDownloadsFolder) wordDownloads.removeFileLocal(id);
  };
  syncDeleteExampleRef.current = (id: string) => {
    if (sharesSameDownloadsFolder) exampleDownloads.removeFileLocal(id);
  };

  // Extension background auto-sync state machine
  const {
    autoSyncMessage,
    triggerDictAutoSync,
    clearAutoSyncState,
    scheduleChainSync,
    resetWordSyncHistory,
  } = useDictAutoSync({
    cambridgeMode: settings.cambridgeMode || 'english',
    onNotify: showToast,
    onNotFound: useCallback((site: 'cambridge' | 'oxford' | 'hanzii', missingWord: string) => {
      if (site === 'cambridge') {
        setDictData((prev) =>
          prev
            ? {
                ...prev,
                entryError: `Không tìm thấy mục từ "${missingWord}" trên Cambridge Dictionary.`,
              }
            : prev,
        );
      }
    }, []),
  });

  const activeLang: LanguageCode = settings.activeLanguage || 'en';
  const activeLangDef = useMemo(() => getLanguageDefinition(activeLang), [activeLang]);
  const activeProfile = useMemo(
    () => settings.languageProfiles?.[activeLang] ?? createDefaultLanguageProfile(activeLang),
    [activeLang, settings.languageProfiles],
  );

  const refreshAnkiStatus = useCallback(async () => {
    try {
      const status = await api.getAnkiStatus();
      setAnkiStatus(status);
      if (status.connected) {
        const meta = await api.getAnkiMeta();
        setAnkiDecks(meta.decks);
      }
    } catch {
      setAnkiStatus({ connected: false });
    }
  }, []);

  const handleLookup = useCallback(
    async (targetWord: string, refresh = false, langOverride?: LanguageCode) => {
      const clean = targetWord.trim();
      if (!clean) return;
      const lookupLang = langOverride ?? activeLang;
      const lookupLangDef = getLanguageDefinition(lookupLang);
      clearAutoSyncState();
      if (lookupLang === 'en' || lookupLang === 'zh') resetWordSyncHistory(clean);
      if (wordDownloads.filter === 'cambridge_audio') wordDownloads.clearSelection(true);

      setDictLoading(true);
      try {
        const res = await api.lookupDictionary(clean, lookupLang, refresh);
        setDictData(res);
        setSelectedSenses([]);

        const readingItems = res.readings ?? [];
        if (readingItems.length > 0) {
          const matched =
            (lookupLangDef.normalizePos && draft.fields.partOfSpeech
              ? readingItems.find(
                  (r) => normalizePos(r.pos) === normalizePos(draft.fields.partOfSpeech),
                )
              : undefined) ?? readingItems[0];
          const formattedReading = lookupLangDef.stripReadingSlashes
            ? stripIpaSlashes(matched.reading)
            : matched.reading;
          if (languageHasField(lookupLang, 'ipa')) {
            draft.setField('ipa', formattedReading);
          }
          if (!draft.fields.partOfSpeech && matched.pos) {
            draft.setField('partOfSpeech', matched.pos);
          }

          if (languageHasField(lookupLang, 'pastForms')) {
            const matchedPastForms =
              matched.autoFields?.pastForms ||
              readingItems.find((r) => r.autoFields?.pastForms)?.autoFields?.pastForms ||
              '';
            draft.setField('pastForms', matchedPastForms);
          }
          if (languageHasField(lookupLang, 'furigana')) {
            const matchedFurigana =
              matched.autoFields?.furigana || buildJapaneseFurigana(clean, formattedReading);
            draft.setField('furigana', matchedFurigana);
          }
          if (languageHasField(lookupLang, 'hanja')) {
            const matchedHanja =
              matched.autoFields?.hanja || res.entries[0]?.autoFields?.hanja || '';
            draft.setField('hanja', matchedHanja);
          }
        } else {
          draft.setField('pastForms', '');
          draft.setField('furigana', '');
          draft.setField('hanja', '');
          const entryWithReading = res.entries.find((e) => e.reading);
          if (entryWithReading?.reading && languageHasField(lookupLang, 'ipa')) {
            const val = lookupLangDef.stripReadingSlashes
              ? stripIpaSlashes(entryWithReading.reading)
              : entryWithReading.reading;
            draft.setField('ipa', val);
            if (languageHasField(lookupLang, 'furigana')) {
              const fg =
                entryWithReading.autoFields?.furigana || buildJapaneseFurigana(clean, val);
              draft.setField('furigana', fg);
            }
          }
          if (languageHasField(lookupLang, 'hanja')) {
            const matchedHanja = res.entries[0]?.autoFields?.hanja || '';
            draft.setField('hanja', matchedHanja);
          }
          if (!draft.fields.partOfSpeech && res.entries[0]?.pos) {
            draft.setField('partOfSpeech', res.entries[0].pos);
          }
        }

        if (lookupLang === 'en') {
          const isFallbackOnly =
            res.entries.length > 0 && res.entries.every((e) => e.id.startsWith('fdict_'));
          const hasNoCambridgeEntries = res.entries.length === 0;
          const hasNoOxfordEntries = (res.oxford?.entries?.length ?? 0) === 0;
          if (hasNoCambridgeEntries || isFallbackOnly) {
            triggerDictAutoSync('cambridge', clean, res.primaryUrl, refresh);
          } else if (hasNoOxfordEntries) {
            triggerDictAutoSync('oxford', clean, res.secondaryUrl || '', refresh);
          }
        } else if (lookupLang === 'zh') {
          if (languageHasField(lookupLang, 'synonyms')) {
            draft.setField('synonyms', res.synonyms?.length ? res.synonyms.join(', ') : '');
          }
          if (languageHasField(lookupLang, 'antonyms')) {
            draft.setField('antonyms', res.antonyms?.length ? res.antonyms.join(', ') : '');
          }
          const hasHanziiEntries = res.entries.some((e) => e.sourceId === 'hanzii');
          if (!hasHanziiEntries) {
            triggerDictAutoSync('hanzii', clean, res.primaryUrl, refresh);
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Lỗi khi tra từ điển.', 'error');
      } finally {
        setDictLoading(false);
      }
    },
    [
      activeLang,
      clearAutoSyncState,
      draft,
      resetWordSyncHistory,
      showToast,
      triggerDictAutoSync,
      wordDownloads,
    ],
  );

  // Load settings & status on mount; clear any leftover temporary Cambridge audio & unused temp images
  useEffect(() => {
    void api.clearCambridgeAudios().catch(() => {});
    void api.clearTempImages().catch(() => {});
    api
      .getSettings()
      .then((s) => {
        setSettings(s);
        setWordModelOverride(s.openai.model);
        setWordSpeedOverride(s.openai.speed);
        const initialWordFilter: DownloadsFilterMode =
          s.wordAudioDownloads.filterMode || 'cambridge_audio';
        const initialExampleFilter: DownloadsFilterMode =
          s.elevenlabsDownloads.filterMode === 'all_audio' ? 'all_audio' : 'elevenlabs_only';
        wordDownloads.setFilter(initialWordFilter);
        wordDownloads.setDir(s.wordAudioDownloads.downloadsDir);
        exampleDownloads.setFilter(initialExampleFilter);
        exampleDownloads.setDir(s.elevenlabsDownloads.downloadsDir);
        setTargetDeck(s.defaultDeck);
        void exampleDownloads.refresh(initialExampleFilter);
        if (s.wordAudioSource === 'folder_scan') {
          if (initialWordFilter === 'cambridge_audio') {
            wordDownloads.clearSelection(true);
          } else {
            void wordDownloads.refresh(initialWordFilter);
          }
        }
      })
      .catch(() => {
        void exampleDownloads.refresh();
      });
    void refreshAnkiStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshAnkiStatus]);

  // SSE stream handlers
  const handleInboxMessage = useCallback(
    (msg: InboxMessage) => {
      const sourceHost = msg.sourceUrl
        ? new URL(msg.sourceUrl).hostname.replace(/^www\./, '')
        : 'Extension';

      if (msg.target === 'word') {
        draft.setField('word', msg.text);
        draft.setLastInboxBadge({ target: 'word', source: sourceHost });
        triggerFieldFlash('word');
        showToast(`Đã nhận từ "${msg.text}" từ ${sourceHost}`, 'info');
        void handleLookup(msg.text);
      } else if (msg.target === 'example_en') {
        const formattedExample = settings.gemini.boldTargetWord
          ? autoBoldTargetWordInExample(msg.text, draft.fields.word, {
              lang: activeLang,
              pastForms: draft.fields.pastForms,
            })
          : msg.text;
        draft.setField('exampleEn', (prev) =>
          msg.mode === 'append' && prev.trim()
            ? `${prev.trim()}\n${formattedExample}`
            : formattedExample,
        );
        draft.setLastInboxBadge({ target: 'example_en', source: sourceHost });
        triggerFieldFlash('example_en');
        showToast(`Đã nhận Example (${activeLangDef.shortLabel}) từ ${sourceHost}`, 'success');
      } else if (msg.target === 'example_vi') {
        draft.setField('exampleVi', (prev) =>
          msg.mode === 'append' && prev.trim() ? `${prev.trim()}\n${msg.text}` : msg.text,
        );
        draft.setLastInboxBadge({ target: 'example_vi', source: sourceHost });
        triggerFieldFlash('example_vi');
        showToast(`Đã nhận Example (VI) từ ${sourceHost}`, 'success');
      } else if (msg.target === 'definition') {
        draft.setField('definition', (prev) =>
          msg.mode === 'append' && prev.trim() ? `${prev.trim()}\n${msg.text}` : msg.text,
        );
        triggerFieldFlash('definition');
        showToast(`Đã nhận định nghĩa từ ${sourceHost}`, 'success');
      } else if (msg.target === 'ipa') {
        const clean = stripIpaSlashes(msg.text);
        draft.setField('ipa', clean);
        triggerFieldFlash('ipa');
        showToast(`Đã nhận IPA "${clean}" từ ${sourceHost}`, 'success');
      }
    },
    [
      activeLang,
      activeLangDef.shortLabel,
      draft,
      handleLookup,
      settings.gemini.boldTargetWord,
      showToast,
      triggerFieldFlash,
    ],
  );

  const handleInboxImage = useCallback(
    (img: TempImageMedia) => {
      const sourceLabel = img.sourceUrl
        ? new URL(img.sourceUrl).hostname.replace(/^www\./, '')
        : img.sourceTitle || 'Clipboard';
      draft.setCardImage(img);
      draft.setLastInboxBadge({ target: 'image', source: sourceLabel });
      triggerFieldFlash('image');
      showToast(`Đã tự động lấy ảnh từ ${sourceLabel}`, 'success');
    },
    [draft, showToast, triggerFieldFlash],
  );

  const handleDictionarySync = useCallback(
    (sync: DictionarySyncEvent) => {
      if (sync.word) {
        draft.setField('word', (curr) => (curr.trim() ? curr : sync.word));
      }

      if (sync.source === 'weblio' && sync.unified) {
        const synced = sync.unified;
        setDictData({ ...synced, cached: false });
        setSelectedSenses([]);
        const rd = synced.readings[0]?.reading || synced.entries[0]?.reading || '';
        if (rd) {
          draft.setField('ipa', rd);
          const fg =
            synced.readings[0]?.autoFields?.furigana || buildJapaneseFurigana(synced.word, rd);
          if (fg) draft.setField('furigana', fg);
        }
        if (synced.entries[0]?.pos) {
          draft.setField('partOfSpeech', (curr) => curr || synced.entries[0].pos);
        }
        showToast(`Đã đồng bộ Weblio "${synced.word}"${rd ? ` (${rd})` : ''}!`, 'success');
      } else if (sync.source === 'daum' && sync.unified) {
        const synced = sync.unified;
        setDictData({ ...synced, cached: false });
        setSelectedSenses([]);
        const hj =
          synced.readings.find((r) => r.autoFields?.hanja)?.autoFields?.hanja ||
          synced.entries.find((e) => e.autoFields?.hanja)?.autoFields?.hanja ||
          '';
        if (hj) {
          draft.setField('hanja', hj);
        }
        showToast(
          `Đã đồng bộ Daum "${synced.word}"${hj ? ` [${hj}]` : ''}!`,
          'success',
        );
      } else if (sync.source === 'hanzii' && sync.unified) {
        const synced = sync.unified;
        clearAutoSyncState();
        setDictData({ ...synced, cached: false });
        setSelectedSenses([]);
        const py =
          synced.readings[0]?.reading || synced.entries.find((e) => e.reading)?.reading || '';
        if (py) {
          draft.setField('ipa', py);
        }
        if (synced.synonyms && synced.synonyms.length > 0) {
          draft.setField('synonyms', synced.synonyms.join(', '));
        }
        if (synced.antonyms && synced.antonyms.length > 0) {
          draft.setField('antonyms', synced.antonyms.join(', '));
        }
        showToast(
          `Đã đồng bộ Hanzii "${synced.word}"${py ? ` (${py})` : ''}!`,
          'success',
        );
      } else if (sync.source === 'cambridge' && sync.unified) {
        const synced = sync.unified;
        clearAutoSyncState();
        setDictData({ ...synced, cached: false });
        setSelectedSenses([]);
        if (synced.entries[0]?.pos) {
          draft.setField('partOfSpeech', (curr) => curr || synced.entries[0].pos);
        }
        const preferredReading =
          synced.readings.find((r) => r.label === 'US') ??
          synced.readings[0] ??
          (() => {
            const eUs = synced.entries.find((e) => e.reading);
            if (eUs?.reading) return { reading: eUs.reading, label: 'US' as const };
            const eUk = synced.entries.find((e) => e.altReading);
            if (eUk?.altReading) return { reading: eUk.altReading, label: 'UK' as const };
            return undefined;
          })();
        const ipaVal = stripIpaSlashes(preferredReading?.reading || '');
        const ukSet = new Set(
          [
            ...synced.readings
              .filter((r) => r.label === 'UK')
              .map((r) => stripIpaSlashes(r.reading)),
            ...synced.entries.map((e) => stripIpaSlashes(e.altReading || '')),
          ].filter(Boolean),
        );
        const hasOxfordUs = Boolean(synced.oxford?.entries.some((e) => e.usIpa));
        if (ipaVal) {
          draft.setField('ipa', (curr) => {
            const cleanCurr = stripIpaSlashes(curr);
            if (!cleanCurr) return ipaVal;
            if (preferredReading?.label === 'US' && ukSet.has(cleanCurr)) return ipaVal;
            if (!hasOxfordUs) return ipaVal;
            return curr;
          });
        }
        showToast(
          `Đã đồng bộ Cambridge "${synced.word}" (${synced.entries.length} mục từ)!`,
          'success',
        );

        if (
          settings.wordAudioSource === 'folder_scan' &&
          settings.wordAudioDownloads.filterMode === 'cambridge_audio'
        ) {
          wordDownloads.setFilter('cambridge_audio');
          void wordDownloads.refresh('cambridge_audio', {
            autoSelectUs: true,
            targetWord: synced.word,
          });
        }

        if ((synced.oxford?.entries?.length ?? 0) === 0) {
          scheduleChainSync('oxford', synced.word, synced.secondaryUrl || '', 300);
        }
      } else if (sync.source === 'oxford' && sync.unified) {
        const synced = sync.unified;
        clearAutoSyncState();
        setDictData((prev) => {
          if (
            prev &&
            prev.lang === 'en' &&
            prev.word.trim().toLowerCase() === synced.word.trim().toLowerCase() &&
            synced.entries.length === 0 &&
            prev.entries.length > 0
          ) {
            return {
              ...synced,
              cached: false,
              entries: prev.entries,
              cambridge: prev.cambridge,
              primaryUrl: prev.primaryUrl || synced.primaryUrl,
            };
          }
          return { ...synced, cached: false };
        });
        const oxIpa = stripIpaSlashes(
          (synced.readings.find((r) => r.label === 'US') ?? synced.readings[0])?.reading || '',
        );
        const oxPastForms =
          synced.readings.find((r) => r.autoFields?.pastForms)?.autoFields?.pastForms || '';
        if (oxIpa) {
          draft.setField('ipa', oxIpa);
          if (synced.readings[0]?.pos) {
            draft.setField('partOfSpeech', (curr) => curr || synced.readings[0].pos);
          }
        }
        if (oxPastForms) draft.setField('pastForms', oxPastForms);
        showToast(
          oxPastForms
            ? `Đã đồng bộ Oxford (${oxIpa || 'IPA'} · ${oxPastForms})!`
            : `Đã đồng bộ Oxford US IPA "${oxIpa || ''}"!`,
          'success',
        );
      }
    },
    [
      clearAutoSyncState,
      draft,
      scheduleChainSync,
      settings.wordAudioDownloads.filterMode,
      settings.wordAudioSource,
      showToast,
      wordDownloads,
    ],
  );

  const sseConnected = useSseInbox({
    onInbox: handleInboxMessage,
    onInboxImage: handleInboxImage,
    onDictionarySync: handleDictionarySync,
    onDownloadsUpdated: exampleDownloads.handleSseScan,
    onWordDownloadsUpdated: wordDownloads.handleSseScan,
  });

  const resetEditor = useCallback(
    (withUndo = false) => {
      const hadContent = draft.hasContent();
      const snapshot = draft.captureSnapshot();
      const hasUndoableImage = Boolean(withUndo && hadContent && snapshot.cardImage?.id);

      draft.clearDraft(!hasUndoableImage);
      if (hasUndoableImage && snapshot.cardImage?.id) {
        // Delete the temp image file automatically if the user does not click Undo within 5.6s
        draft.scheduleDelayedImageDelete(snapshot.cardImage.id, 5600);
      }

      setDictData(null);
      setSelectedSenses([]);
      clearAutoSyncState();
      setWordTakes([]);
      setSelectedWordTakeId(null);
      setExampleTakes([]);
      setSelectedExampleTakeId(null);
      lastAutoEdgeWordKeyRef.current = '';
      lastAutoEdgeExampleKeyRef.current = '';
      lastElevenLabsIntentRef.current = null;
      wordDownloads.clearSelection(wordDownloads.filter === 'cambridge_audio');
      exampleDownloads.clearSelection(false);
      void api.clearCambridgeAudios().catch(() => {});
      setWordAudioError(null);
      setExampleAudioError(null);

      if (withUndo && hadContent) {
        showToast('Đã xóa trắng biểu mẫu.', 'info', {
          label: 'Hoàn tác',
          onClick: () => {
            draft.restoreSnapshot(snapshot);
            dismissToast();
          },
        });
      }
    },
    [clearAutoSyncState, dismissToast, draft, exampleDownloads, showToast, wordDownloads],
  );

  const handleSwitchLanguage = useCallback(
    async (nextLang: LanguageCode) => {
      if (nextLang === activeLang) return;
      const nextProfile =
        settings.languageProfiles?.[nextLang] ?? createDefaultLanguageProfile(nextLang);
      setSettings((prev) => ({
        ...prev,
        activeLanguage: nextLang,
        defaultDeck: nextProfile.defaultDeck,
        defaultNoteType: nextProfile.defaultNoteType,
        posFormat: nextProfile.posFormat,
        fieldMapping: nextProfile.fieldMapping,
        visibleFields: nextProfile.visibleFields,
        customFields: nextProfile.customFields,
      }));
      setTargetDeck(nextProfile.defaultDeck);
      resetEditor(false);
      showToast(`Đã chuyển sang chế độ ${getLanguageDefinition(nextLang).name}.`, 'info');
      try {
        const updated = await api.saveSettings({ activeLanguage: nextLang });
        setSettings(updated);
      } catch {
        // ignore save error, local state already switched
      }
    },
    [activeLang, resetEditor, settings.languageProfiles, showToast],
  );

  const handleChangeCambridgeMode = useCallback(
    async (nextMode: CambridgeDictMode) => {
      const currentMode: CambridgeDictMode = settings.cambridgeMode || 'english';
      if (nextMode === currentMode) return;
      const enProfile =
        settings.languageProfiles?.en ?? createDefaultLanguageProfile('en');
      const nextEnProfile = { ...enProfile, cambridgeMode: nextMode };
      setSettings((prev) => ({
        ...prev,
        cambridgeMode: nextMode,
        languageProfiles: {
          ...prev.languageProfiles,
          en: nextEnProfile,
        },
      }));
      const modeLabel =
        nextMode === 'learner-english' ? "Cambridge Learner's" : 'Cambridge English';
      showToast(`Đã chuyển từ điển sang ${modeLabel}.`, 'info');
      try {
        const updated = await api.saveSettings({
          cambridgeMode: nextMode,
          languageProfiles: {
            ...settings.languageProfiles,
            en: nextEnProfile,
          },
        });
        setSettings(updated);
      } catch {
        // ignore save error, local state already updated
      }
      const currentWord = draft.fields.word.trim();
      if (activeLang === 'en' && currentWord) {
        resetWordSyncHistory(currentWord);
        void handleLookup(currentWord, true, 'en');
      }
    },
    [
      activeLang,
      draft.fields.word,
      handleLookup,
      resetWordSyncHistory,
      settings.cambridgeMode,
      settings.languageProfiles,
      showToast,
    ],
  );

  const handleSelectMappingPreset = useCallback(
    async (presetId: string) => {
      const target = (activeProfile.mappingPresets ?? []).find((p) => p.id === presetId);
      if (!target) return;
      const nextProfile = {
        ...activeProfile,
        defaultDeck: target.defaultDeck,
        defaultNoteType: target.defaultNoteType,
        posFormat: target.posFormat,
        fieldMapping: { ...target.fieldMapping },
        visibleFields: { ...DEFAULT_FIELD_VISIBILITY, ...target.visibleFields },
        customFields: target.customFields.map((cf) => ({ ...cf })),
        activeMappingPresetId: target.id,
      };
      setSettings((prev) => ({
        ...prev,
        defaultDeck: nextProfile.defaultDeck,
        defaultNoteType: nextProfile.defaultNoteType,
        posFormat: nextProfile.posFormat,
        fieldMapping: nextProfile.fieldMapping,
        visibleFields: nextProfile.visibleFields,
        customFields: nextProfile.customFields,
        languageProfiles: {
          ...prev.languageProfiles,
          [activeLang]: nextProfile,
        },
      }));
      setTargetDeck(nextProfile.defaultDeck);
      showToast(`Đã áp dụng cấu hình mapping "${target.name}".`, 'success');
      try {
        const updated = await api.saveSettings({
          languageProfiles: {
            ...settings.languageProfiles,
            [activeLang]: nextProfile,
          },
        });
        setSettings(updated);
      } catch {
        // ignore save error
      }
    },
    [activeLang, activeProfile, settings.languageProfiles, showToast],
  );

  const handleSelectPos = (nextPos: string) => {
    let resolvedPos = nextPos;
    if (activeLangDef.normalizePos && nextPos.trim() && !/\([^)]*\)\s*$/.test(nextPos.trim())) {
      const targetNorm = normalizePos(nextPos);
      const matchingGuidewords = selectedSenses
        .filter((s) => !s.pos || normalizePos(s.pos) === targetNorm)
        .map((s) => s.guideword || '')
        .filter(Boolean);
      if (matchingGuidewords.length > 0) {
        resolvedPos = formatPosWithGuideword(nextPos, matchingGuidewords);
      }
    }
    draft.setField('partOfSpeech', resolvedPos);
    const norm = activeLangDef.normalizePos ? normalizePos(resolvedPos) : resolvedPos.trim();
    const rdMatch = dictData?.readings.find((r) =>
      activeLangDef.normalizePos ? normalizePos(r.pos) === norm : r.pos === norm,
    );
    if (rdMatch) {
      draft.setField(
        'ipa',
        activeLangDef.stripReadingSlashes ? stripIpaSlashes(rdMatch.reading) : rdMatch.reading,
      );
      if (rdMatch.autoFields?.pastForms) draft.setField('pastForms', rdMatch.autoFields.pastForms);
      if (rdMatch.autoFields?.furigana) draft.setField('furigana', rdMatch.autoFields.furigana);
      return;
    }
    const entryMatch = dictData?.entries.find(
      (e) =>
        (activeLangDef.normalizePos ? normalizePos(e.pos) === norm : e.pos === norm) &&
        Boolean(e.reading),
    );
    if (entryMatch?.reading) {
      draft.setField(
        'ipa',
        activeLangDef.stripReadingSlashes
          ? stripIpaSlashes(entryMatch.reading)
          : entryMatch.reading,
      );
      if (entryMatch.autoFields?.furigana) {
        draft.setField('furigana', entryMatch.autoFields.furigana);
      }
    }
  };

  const handleToggleCambridgeSense = (
    senseId: string,
    senseText: string,
    entryPos: string,
    guideword?: string,
    entryAutoFields?: Record<string, string>,
    explanation?: string,
  ) => {
    const exists = selectedSenses.some((s) => s.id === senseId);
    const next = exists
      ? selectedSenses.filter((s) => s.id !== senseId)
      : [...selectedSenses, { id: senseId, text: senseText, explanation, pos: entryPos, guideword }];

    setSelectedSenses(next);

    if (activeLang === 'zh' && languageHasField(activeLang, 'wordVi')) {
      const isHanziiViSense = (id: string) =>
        id.startsWith('hanzii_ext_') && !id.startsWith('hanzii_ext_zh_');
      const viLines = next
        .filter((s) => isHanziiViSense(s.id))
        .map((s) => s.text)
        .filter(Boolean);
      const defLines = next
        .map((s) => (isHanziiViSense(s.id) ? s.explanation || '' : s.text))
        .filter(Boolean);
      draft.setField('wordVi', viLines.join('; '));
      draft.setField('definition', defLines.join('\n'));
    } else {
      draft.setField('definition', next.map((s) => s.text).join('\n'));
    }

    if (!exists && entryAutoFields?.hanja && languageHasField(activeLang, 'hanja')) {
      draft.setField('hanja', entryAutoFields.hanja);
    }

    if (activeLangDef.normalizePos) {
      const currentBasePos = stripPosGuideword(draft.fields.partOfSpeech);
      const posFieldVisible =
        activeProfile.visibleFields?.partOfSpeech ?? DEFAULT_FIELD_VISIBILITY.partOfSpeech;
      if (currentBasePos || (posFieldVisible && entryPos)) {
        const targetBasePos = !exists && entryPos ? entryPos : currentBasePos || entryPos;
        const matchingGuidewords = next
          .filter((s) => !s.pos || normalizePos(s.pos) === normalizePos(targetBasePos))
          .map((s) => s.guideword || '')
          .filter(Boolean);
        const nextPosValue = formatPosWithGuideword(targetBasePos, matchingGuidewords);
        if (nextPosValue) {
          if (normalizePos(targetBasePos) !== normalizePos(draft.fields.partOfSpeech)) {
            handleSelectPos(nextPosValue);
          } else {
            draft.setField('partOfSpeech', nextPosValue);
          }
        }
      }
    } else if (!draft.fields.partOfSpeech && entryPos) {
      handleSelectPos(entryPos);
    }
  };

  const handleClearSelectedSenses = () => {
    setSelectedSenses([]);
    draft.setField('definition', '');
    if (languageHasField(activeLang, 'wordVi')) {
      draft.setField('wordVi', '');
    }
    if (activeLangDef.normalizePos && draft.fields.partOfSpeech.trim()) {
      const basePos = stripPosGuideword(draft.fields.partOfSpeech);
      if (basePos !== draft.fields.partOfSpeech.trim()) {
        draft.setField('partOfSpeech', basePos);
      }
    }
  };

  const activeEdgeVoice =
    settings.edgeTts?.voices?.[activeLang] || DEFAULT_EDGE_TTS_CONFIG.voices[activeLang];
  const activeEdgeRate = settings.edgeTts?.rate ?? DEFAULT_EDGE_TTS_CONFIG.rate;

  const activeElevenCfg = settings.elevenlabsApi ?? DEFAULT_ELEVENLABS_API_CONFIG;
  const activeElevenVoiceId = activeElevenCfg.voices?.[activeLang] || '';
  const activeElevenVoiceLabel =
    activeElevenCfg.voiceNames?.[activeLang] || activeElevenVoiceId || 'Chưa chọn giọng';
  const activeElevenModelId = activeElevenCfg.modelId || DEFAULT_ELEVENLABS_MODEL;
  const activeElevenSpeed = activeElevenCfg.speed ?? 1.0;

  const handleGenerateWordAudio = async () => {
    autoEdgeWordSeqRef.current += 1;
    setWordAudioLoading(true);
    setWordAudioError(null);
    try {
      const source = settings.wordAudioSource;
      const take = await api.generateWordAudio(
        source === 'edge_tts'
          ? {
              text: draft.fields.word,
              provider: 'edge',
              lang: activeLang,
              voice: activeEdgeVoice,
              speed: activeEdgeRate,
            }
          : source === 'elevenlabs_api'
            ? {
                text: draft.fields.word,
                provider: 'elevenlabs',
                lang: activeLang,
                model: activeElevenModelId,
                voice: activeElevenVoiceId,
                voiceName: activeElevenVoiceLabel,
                speed: activeElevenSpeed,
              }
            : {
                text: draft.fields.word,
                provider: 'openai',
                model: wordModelOverride,
                voice: activeProfile.ttsVoice || settings.openai.voice || 'alloy',
                speed: wordSpeedOverride,
                instructions: activeProfile.ttsInstructions || settings.openai.instructions,
              },
      );
      setWordTakes((prev) => [...prev, take]);
      setSelectedWordTakeId(take.id);
    } catch (err) {
      setWordAudioError(err instanceof Error ? err.message : 'Lỗi tạo audio từ vựng.');
    } finally {
      setWordAudioLoading(false);
    }
  };

  const handleDeleteWordTake = async (id: string) => {
    await api.deleteAudioTake(id).catch(() => {});
    setWordTakes((prev) => prev.filter((t) => t.id !== id));
    if (selectedWordTakeId === id) setSelectedWordTakeId(null);
  };

  const handleGenerateExampleAudio = async () => {
    autoEdgeExampleSeqRef.current += 1;
    setExampleAudioLoading(true);
    setExampleAudioError(null);
    try {
      const isEleven = settings.exampleAudioSource === 'elevenlabs_api';
      const take = await api.generateExampleAudio(
        isEleven
          ? {
              text: cleanTextForTts(draft.fields.exampleEn),
              provider: 'elevenlabs',
              lang: activeLang,
              model: activeElevenModelId,
              voice: activeElevenVoiceId,
              voiceName: activeElevenVoiceLabel,
              speed: activeElevenSpeed,
            }
          : {
              text: cleanTextForTts(draft.fields.exampleEn),
              provider: 'edge',
              lang: activeLang,
              voice: activeEdgeVoice,
              speed: activeEdgeRate,
            },
      );
      setExampleTakes((prev) => [...prev, take]);
      setSelectedExampleTakeId(take.id);
    } catch (err) {
      setExampleAudioError(err instanceof Error ? err.message : 'Lỗi tạo audio câu ví dụ.');
    } finally {
      setExampleAudioLoading(false);
    }
  };

  const handleDeleteExampleTake = async (id: string) => {
    await api.deleteAudioTake(id).catch(() => {});
    setExampleTakes((prev) => prev.filter((t) => t.id !== id));
    if (selectedExampleTakeId === id) setSelectedExampleTakeId(null);
  };

  const openElevenLabsTabViaExtension = (payload: {
    url: string;
    id?: string;
    text?: string;
    label?: string;
  }): Promise<boolean> => {
    if (document.documentElement.dataset.assExtAutosync !== '1') {
      return Promise.resolve(false);
    }
    const requestId = `el_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve(ok);
      };
      const onMessage = (event: MessageEvent) => {
        if (event.source !== window) return;
        const data = event.data as
          | { type?: string; requestId?: string; ok?: boolean }
          | undefined;
        if (data?.type === 'ASS_WEB_OPEN_ELEVENLABS_RESULT' && data.requestId === requestId) {
          done(Boolean(data.ok));
        }
      };
      const timer = window.setTimeout(() => done(false), 250);
      window.addEventListener('message', onMessage);
      window.postMessage(
        {
          type: 'ASS_WEB_OPEN_ELEVENLABS',
          requestId,
          url: payload.url,
          id: payload.id,
          text: payload.text,
          label: payload.label,
        },
        '*',
      );
    });
  };

  const openElevenLabsHandoff = async (rawText: string, label: string) => {
    const clean = cleanTextForTts(rawText);
    const targetUrl = 'https://elevenlabs.io/app/speech-synthesis/text-to-speech';
    let handoffId: string | undefined;
    if (clean) {
      try {
        const res = await api.sendElevenLabsHandoff(clean, label);
        handoffId = res.id;
        showToast(
          `Đã gửi ${label} sang ElevenLabs (Extension sẽ tự điền vào ô nhập).`,
          'success',
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : `Không gửi được ${label} sang hàng đợi ElevenLabs.`,
          'error',
        );
      }
    }
    const openedByExtension = await openElevenLabsTabViaExtension({
      url: targetUrl,
      id: handoffId,
      text: clean,
      label,
    });
    if (!openedByExtension) {
      window.open(targetUrl, 'ass_elevenlabs');
    }
  };

  const handleOpenElevenLabsWithWord = () => {
    lastElevenLabsIntentRef.current = { kind: 'word', at: Date.now() };
    return openElevenLabsHandoff(draft.fields.word, 'từ vựng');
  };

  const handleOpenElevenLabsWithText = () => {
    lastElevenLabsIntentRef.current = { kind: 'example', at: Date.now() };
    return openElevenLabsHandoff(draft.fields.exampleEn, 'câu ví dụ');
  };

  const handleLoadFallbackDictionary = async () => {
    const clean = draft.fields.word.trim();
    if (!clean) return;
    setFallbackLoading(true);
    try {
      const res = await api.lookupFallbackDictionary(clean, activeLang);
      setDictData((prev) => ({
        ...res,
        readings: res.readings.length > 0 ? res.readings : (prev?.readings ?? []),
      }));
      if (res.readings[0]?.reading) {
        const rd = activeLangDef.stripReadingSlashes
          ? stripIpaSlashes(res.readings[0].reading)
          : res.readings[0].reading;
        draft.setField('ipa', (curr) => (curr.trim() ? curr : rd));
        if (languageHasField(activeLang, 'furigana')) {
          const fg = res.readings[0].autoFields?.furigana || buildJapaneseFurigana(clean, rd);
          if (fg) draft.setField('furigana', (curr) => (curr.trim() ? curr : fg));
        }
      }
      if (languageHasField(activeLang, 'hanja')) {
        const hj =
          res.readings.find((r) => r.autoFields?.hanja)?.autoFields?.hanja ||
          res.entries.find((e) => e.autoFields?.hanja)?.autoFields?.hanja ||
          '';
        if (hj) draft.setField('hanja', (curr) => (curr.trim() ? curr : hj));
      }
      if (res.entries.length > 0) {
        showToast(activeLangDef.fallbackToastMessage, 'info');
      } else if (res.entryError) {
        showToast(res.entryError, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không tải được nguồn dự phòng.', 'error');
    } finally {
      setFallbackLoading(false);
    }
  };

  const handleSelectDictionaryImage = async (img: DictionaryImageItem) => {
    setSelectingDictImageUrl(img.url);
    try {
      const uploaded = await api.uploadTempImage({
        imageUrl: img.url,
        filename: `${draft.fields.word.trim() || 'hanzii'}.jpg`,
      });
      draft.setCardImage(uploaded);
      draft.setLastInboxBadge({ target: 'image', source: img.source || 'Hanzii' });
      triggerFieldFlash('image');
      showToast('Đã chọn hình ảnh minh họa từ từ điển.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không tải được hình ảnh minh họa từ từ điển.',
        'error',
      );
    } finally {
      setSelectingDictImageUrl(null);
    }
  };

  const activeDeck = targetDeck || activeProfile.defaultDeck;

  const handleSaveCard = useCallback(async () => {
    if (!draft.fields.word.trim()) {
      showToast('Vui lòng nhập từ vựng trước khi lưu.', 'error');
      wordInputRef.current?.focus();
      return;
    }

    setSavingCard(true);
    try {
      const vis = { ...DEFAULT_FIELD_VISIBILITY, ...(activeProfile.visibleFields ?? {}) };
      const isWordFolderMode = settings.wordAudioSource === 'folder_scan';

      await api.saveCardToAnki({
        lang: activeLang,
        mode: 'create',
        deckName: activeDeck,
        modelName: activeProfile.defaultNoteType,
        values: {
          word: draft.fields.word,
          partOfSpeech: vis.partOfSpeech ? draft.fields.partOfSpeech : '',
          ipa: languageHasField(activeLang, 'ipa') && vis.ipa ? draft.fields.ipa : '',
          typeAnswer: vis.typeAnswer ? draft.fields.typeAnswer : '',
          pastForms:
            languageHasField(activeLang, 'pastForms') && vis.pastForms
              ? draft.fields.pastForms
              : '',
          furigana:
            languageHasField(activeLang, 'furigana') && vis.furigana ? draft.fields.furigana : '',
          hanja: languageHasField(activeLang, 'hanja') && vis.hanja ? draft.fields.hanja : '',
          wordVi: languageHasField(activeLang, 'wordVi') && vis.wordVi ? draft.fields.wordVi : '',
          synonyms:
            languageHasField(activeLang, 'synonyms') && vis.synonyms ? draft.fields.synonyms : '',
          antonyms:
            languageHasField(activeLang, 'antonyms') && vis.antonyms ? draft.fields.antonyms : '',
          definition: vis.definition ? draft.fields.definition : '',
          exampleEn: vis.exampleEn ? draft.fields.exampleEn : '',
          exampleVi: vis.exampleVi ? draft.fields.exampleVi : '',
        },
        customValues: draft.fields.customValues,
        imageTempId: vis.image ? (draft.cardImage?.id ?? null) : null,
        keepExistingImage: false,
        wordAudioTakeId: vis.wordAudio && !isWordFolderMode ? selectedWordTakeId : null,
        wordDownloadFileId:
          vis.wordAudio && isWordFolderMode ? wordDownloads.selectedFileId : null,
        exampleAudioTakeId:
          vis.exampleAudio &&
          (settings.exampleAudioSource === 'edge_tts' ||
            settings.exampleAudioSource === 'elevenlabs_api')
            ? selectedExampleTakeId
            : null,
        exampleDownloadFileId:
          vis.exampleAudio && settings.exampleAudioSource === 'elevenlabs_downloads'
            ? exampleDownloads.selectedFileId
            : null,
        keepExistingWordAudio: false,
        keepExistingExampleAudio: false,
      });

      const deletedExampleSource = Boolean(
        exampleDownloads.selectedFileId && settings.elevenlabsDownloads.deleteSourceAfterSave,
      );
      const deletedWordSource = Boolean(
        isWordFolderMode &&
          wordDownloads.filter !== 'cambridge_audio' &&
          wordDownloads.selectedFileId &&
          settings.wordAudioDownloads.deleteSourceAfterSave,
      );

      if (deletedExampleSource || (sharesSameDownloadsFolder && deletedWordSource)) {
        void exampleDownloads.refresh();
      }
      if (isWordFolderMode && wordDownloads.filter === 'cambridge_audio') {
        wordDownloads.clearSelection(true);
      } else if (deletedWordSource || (sharesSameDownloadsFolder && deletedExampleSource)) {
        void wordDownloads.refresh();
      }

      showToast(`Đã tạo thẻ "${draft.fields.word}" thành công trong Anki!`, 'success');
      resetEditor(false);
      window.setTimeout(() => wordInputRef.current?.focus(), 60);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lưu thẻ vào Anki thất bại.', 'error');
    } finally {
      setSavingCard(false);
    }
  }, [
    activeDeck,
    activeLang,
    activeProfile.defaultNoteType,
    activeProfile.visibleFields,
    draft.cardImage,
    draft.fields,
    exampleDownloads,
    resetEditor,
    selectedExampleTakeId,
    selectedWordTakeId,
    settings.elevenlabsDownloads.deleteSourceAfterSave,
    settings.exampleAudioSource,
    settings.wordAudioDownloads.deleteSourceAfterSave,
    settings.wordAudioSource,
    sharesSameDownloadsFolder,
    showToast,
    wordDownloads,
  ]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (tab === 'settings') return;

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (!savingCard) {
          void handleSaveCard();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        wordInputRef.current?.focus();
        wordInputRef.current?.select();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSaveCard, savingCard, tab]);

  const existingWordAudio = '';
  const existingExampleAudio = '';
  const existingImage = '';

  const readingOptions = dictData?.readings ?? [];
  const hasOxfordPastForms = useMemo(
    () => readingOptions.some((r) => Boolean(r.autoFields?.pastForms)),
    [readingOptions],
  );
  const formattedPosPreview = useMemo(
    () =>
      activeLangDef.supportsPosFormat
        ? formatPosForAnki(draft.fields.partOfSpeech, activeProfile.posFormat)
        : '',
    [activeLangDef.supportsPosFormat, activeProfile.posFormat, draft.fields.partOfSpeech],
  );

  // Extract the vocabulary word (or its inflected/conjugated variant) from the active example sentence
  const extractedTypeAnswer = useMemo(
    () =>
      extractTypeAnswerFromExample(draft.fields.word, draft.fields.exampleEn, {
        lang: activeLang,
        pastForms: draft.fields.pastForms,
      }),
    [activeLang, draft.fields.exampleEn, draft.fields.pastForms, draft.fields.word],
  );

  const lastAutoTypeAnswerRef = useRef<string>('');

  // Automatically sync Type Answer from the example sentence whenever the extracted variant updates,
  // unless the user manually typed an unrelated custom value.
  useEffect(() => {
    const curr = draft.fields.typeAnswer.trim();
    const cleanWord = draft.fields.word.trim();
    if (!cleanWord) {
      if (curr === lastAutoTypeAnswerRef.current && curr !== '') {
        draft.setField('typeAnswer', '');
      }
      lastAutoTypeAnswerRef.current = '';
      return;
    }

    const nextAuto = extractedTypeAnswer || cleanWord;
    const isAutoManaged =
      curr === '' ||
      curr === lastAutoTypeAnswerRef.current ||
      curr.toLowerCase() === cleanWord.toLowerCase();

    if (isAutoManaged && curr !== nextAuto) {
      draft.setField('typeAnswer', nextAuto);
      lastAutoTypeAnswerRef.current = nextAuto;
    } else if (curr === nextAuto) {
      lastAutoTypeAnswerRef.current = nextAuto;
    }
  }, [draft, extractedTypeAnswer]);

  const hasWordAudioSelected =
    settings.wordAudioSource === 'folder_scan'
      ? Boolean(wordDownloads.selectedFileId)
      : Boolean(selectedWordTakeId);

  const effectiveVisibleFields = useMemo(
    () => ({ ...DEFAULT_FIELD_VISIBILITY, ...(activeProfile.visibleFields ?? {}) }),
    [activeProfile.visibleFields],
  );

  const isFieldShown = useCallback(
    (key: ToggleableFieldKey) => Boolean(effectiveVisibleFields[key]),
    [effectiveVisibleFields],
  );

  const visibility = {
    pos: isFieldShown('partOfSpeech'),
    ipa: languageHasField(activeLang, 'ipa') && isFieldShown('ipa'),
    typeAnswer: isFieldShown('typeAnswer'),
    pastForms: languageHasField(activeLang, 'pastForms') && isFieldShown('pastForms'),
    furigana: languageHasField(activeLang, 'furigana') && isFieldShown('furigana'),
    hanja: languageHasField(activeLang, 'hanja') && isFieldShown('hanja'),
    wordVi: languageHasField(activeLang, 'wordVi') && isFieldShown('wordVi'),
    synonyms: languageHasField(activeLang, 'synonyms') && isFieldShown('synonyms'),
    antonyms: languageHasField(activeLang, 'antonyms') && isFieldShown('antonyms'),
    definition: isFieldShown('definition'),
    exampleEn: isFieldShown('exampleEn'),
    exampleVi: isFieldShown('exampleVi'),
    image: isFieldShown('image'),
    wordAudio: isFieldShown('wordAudio'),
    exampleAudio: isFieldShown('exampleAudio'),
  };

  const fieldMetaMap = useMemo(
    () => new Map(activeLangDef.fields.map((f) => [f.key, f])),
    [activeLangDef],
  );

  const fieldLabels = useMemo(() => {
    const m = activeProfile.fieldMapping;
    const fallback = (key: keyof typeof m, def: string) =>
      m[key].trim() || fieldMetaMap.get(key)?.defaultAnkiField || def;
    return {
      word: fallback('word', 'Word'),
      partOfSpeech: fallback('partOfSpeech', 'Part of Speech'),
      ipa: fallback('ipa', 'IPA'),
      typeAnswer: fallback('typeAnswer', 'Type Answer'),
      pastForms: fallback('pastForms', 'Past Simple and Past Participle'),
      furigana: fallback('furigana', 'Furigana'),
      hanja: fallback('hanja', 'Hanja'),
      wordVi: fallback('wordVi', 'Từ vựng (Tiếng Việt)'),
      synonyms: fallback('synonyms', 'Từ đồng nghĩa'),
      antonyms: fallback('antonyms', 'Từ trái nghĩa'),
      definition: fallback('definition', 'Definition'),
      exampleEn: fallback('exampleEn', 'Example'),
      exampleVi: fallback('exampleVi', 'Example (VI)'),
      image: fallback('image', 'Image'),
      wordAudio: fallback('wordAudio', 'Word Audio'),
      exampleAudio: fallback('exampleAudio', 'Example Audio'),
    };
  }, [activeProfile.fieldMapping, fieldMetaMap]);

  const needsSetup = !ankiStatus.connected || !activeDeck || !activeProfile.defaultNoteType;
  const activeVoiceLabel = settings.openai.voice || 'alloy';
  const wordAudioBadgeSummary =
    settings.wordAudioSource === 'edge_tts'
      ? `Edge TTS (${activeEdgeVoice.replace(/Neural$/, '')})`
      : settings.wordAudioSource === 'elevenlabs_api'
        ? `ElevenLabs ${activeElevenModelId} (${activeElevenVoiceLabel})`
        : settings.wordAudioSource === 'folder_scan'
          ? 'Quét thư mục Từ vựng'
          : `OpenAI (${activeVoiceLabel})`;

  // Auto-generate Word Audio via Microsoft Edge TTS whenever word has data
  useEffect(() => {
    if (
      tab === 'settings' ||
      settings.wordAudioSource !== 'edge_tts' ||
      !(settings.edgeTts?.autoGenerateWord ?? true) ||
      !visibility.wordAudio
    ) {
      return;
    }
    const cleanWord = cleanTextForTts(draft.fields.word);
    if (!cleanWord) {
      lastAutoEdgeWordKeyRef.current = '';
      return;
    }
    const key = `${activeLang}|${activeEdgeVoice}|${activeEdgeRate}|${cleanWord}`;
    if (lastAutoEdgeWordKeyRef.current === key) return;

    const timer = window.setTimeout(() => {
      if (lastAutoEdgeWordKeyRef.current === key) return;
      lastAutoEdgeWordKeyRef.current = key;
      const seq = ++autoEdgeWordSeqRef.current;
      setWordAudioLoading(true);
      setWordAudioError(null);
      void api
        .generateWordAudio({
          text: cleanWord,
          provider: 'edge',
          lang: activeLang,
          voice: activeEdgeVoice,
          speed: activeEdgeRate,
        })
        .then((take) => {
          if (autoEdgeWordSeqRef.current !== seq) return;
          setWordTakes((prev) => [...prev.slice(-2), take]);
          setSelectedWordTakeId(take.id);
        })
        .catch((err) => {
          if (autoEdgeWordSeqRef.current !== seq) return;
          lastAutoEdgeWordKeyRef.current = '';
          setWordAudioError(
            err instanceof Error ? err.message : 'Lỗi tự động tạo audio từ vựng (Edge TTS).',
          );
        })
        .finally(() => {
          if (autoEdgeWordSeqRef.current === seq) {
            setWordAudioLoading(false);
          }
        });
    }, 700);

    return () => window.clearTimeout(timer);
  }, [
    activeEdgeRate,
    activeEdgeVoice,
    activeLang,
    draft.fields.word,
    settings.edgeTts?.autoGenerateWord,
    settings.wordAudioSource,
    tab,
    visibility.wordAudio,
  ]);

  // Auto-generate Example Audio via Microsoft Edge TTS whenever example sentence has data
  useEffect(() => {
    if (
      tab === 'settings' ||
      settings.exampleAudioSource !== 'edge_tts' ||
      !(settings.edgeTts?.autoGenerateExample ?? true) ||
      !visibility.exampleAudio
    ) {
      return;
    }
    const cleanExample = cleanTextForTts(draft.fields.exampleEn);
    if (!cleanExample) {
      lastAutoEdgeExampleKeyRef.current = '';
      return;
    }
    const key = `${activeLang}|${activeEdgeVoice}|${activeEdgeRate}|${cleanExample}`;
    if (lastAutoEdgeExampleKeyRef.current === key) return;

    const timer = window.setTimeout(() => {
      if (lastAutoEdgeExampleKeyRef.current === key) return;
      lastAutoEdgeExampleKeyRef.current = key;
      const seq = ++autoEdgeExampleSeqRef.current;
      setExampleAudioLoading(true);
      setExampleAudioError(null);
      void api
        .generateExampleAudio({
          text: cleanExample,
          lang: activeLang,
          voice: activeEdgeVoice,
          speed: activeEdgeRate,
        })
        .then((take) => {
          if (autoEdgeExampleSeqRef.current !== seq) return;
          setExampleTakes((prev) => [...prev.slice(-2), take]);
          setSelectedExampleTakeId(take.id);
        })
        .catch((err) => {
          if (autoEdgeExampleSeqRef.current !== seq) return;
          lastAutoEdgeExampleKeyRef.current = '';
          setExampleAudioError(
            err instanceof Error ? err.message : 'Lỗi tự động tạo audio câu ví dụ (Edge TTS).',
          );
        })
        .finally(() => {
          if (autoEdgeExampleSeqRef.current === seq) {
            setExampleAudioLoading(false);
          }
        });
    }, 850);

    return () => window.clearTimeout(timer);
  }, [
    activeEdgeRate,
    activeEdgeVoice,
    activeLang,
    draft.fields.exampleEn,
    settings.edgeTts?.autoGenerateExample,
    settings.exampleAudioSource,
    tab,
    visibility.exampleAudio,
  ]);

  return (
    <div className="min-h-screen bg-[#f6f7fb] text-slate-900">
      <StudioHeader
        tab={tab}
        activeLang={activeLang}
        activeLangDef={activeLangDef}
        wordAudioBadgeSummary={wordAudioBadgeSummary}
        missingOpenAIKey={settings.wordAudioSource === 'openai_tts' && !settings.openai.hasApiKey}
        sseConnected={sseConnected}
        ankiStatus={ankiStatus}
        shortcutsOpen={shortcutsOpen}
        onChangeTab={setTab}
        onSwitchLanguage={(code) => void handleSwitchLanguage(code)}
        onRefreshAnkiStatus={() => void refreshAnkiStatus()}
        onToggleShortcuts={() => setShortcutsOpen((v) => !v)}
        onCloseShortcuts={() => setShortcutsOpen(false)}
      />

      <ToastBanner toast={toast} onDismiss={dismissToast} />

      <main className="mx-auto max-w-[1600px] px-4 pt-4 pb-24">
        {tab === 'settings' ? (
          <SettingsView
            settings={settings}
            initialSection={settingsSection}
            onSettingsSaved={(next) => {
              const prevMode = settings.cambridgeMode || 'english';
              const nextMode = next.cambridgeMode || 'english';
              setSettings(next);
              setWordModelOverride(next.openai.model);
              setWordSpeedOverride(next.openai.speed);
              wordDownloads.setFilter(next.wordAudioDownloads.filterMode);
              wordDownloads.setDir(next.wordAudioDownloads.downloadsDir);
              exampleDownloads.setFilter(next.elevenlabsDownloads.filterMode);
              exampleDownloads.setDir(next.elevenlabsDownloads.downloadsDir);
              setTargetDeck(next.defaultDeck);
              void exampleDownloads.refresh(next.elevenlabsDownloads.filterMode);
              if (next.wordAudioSource === 'folder_scan') {
                void wordDownloads.refresh(next.wordAudioDownloads.filterMode);
              }
              if (prevMode !== nextMode && draft.fields.word.trim()) {
                resetWordSyncHistory(draft.fields.word.trim());
                setDictData(null);
              }
            }}
            onAnkiStatusRefresh={() => void refreshAnkiStatus()}
          />
        ) : (
          <div className="space-y-4">
            {needsSetup && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200/80 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-900">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    {!ankiStatus.connected
                      ? 'Chưa kết nối được Anki Desktop (hãy mở Anki và cài add-on AnkiConnect).'
                      : 'Bạn chưa chọn Deck hoặc Note Type mặc định để lưu thẻ.'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {!ankiStatus.connected && (
                    <button
                      type="button"
                      onClick={() => void refreshAnkiStatus()}
                      className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100/60"
                    >
                      Thử kết nối lại
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTab('settings')}
                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                  >
                    Mở Cài đặt
                  </button>
                </div>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-12">
              <CardComposer
                activeLang={activeLang}
                activeLangDef={activeLangDef}
                fieldMetaMap={fieldMetaMap}
                fieldLabels={fieldLabels}
                visibility={visibility}
                fields={draft.fields}
                customFields={activeProfile.customFields ?? []}
                wordInputRef={wordInputRef}
                flashField={flashField}
                lastInboxBadge={draft.lastInboxBadge}
                dictLoading={dictLoading}
                dictData={dictData}
                hasOxfordPastForms={hasOxfordPastForms}
                formattedPosPreview={formattedPosPreview}
                extractedTypeAnswer={extractedTypeAnswer}
                cardImage={draft.cardImage}
                existingImage={existingImage}
                imageUploading={draft.imageUploading}
                wordAudioSource={settings.wordAudioSource}
                exampleAudioSource={settings.exampleAudioSource}
                activeVoiceLabel={activeVoiceLabel}
                activeEdgeVoiceLabel={activeEdgeVoice.replace(/Neural$/, '')}
                activeElevenVoiceLabel={activeElevenVoiceLabel}
                activeElevenModelId={activeElevenModelId}
                existingWordAudio={existingWordAudio}
                existingExampleAudio={existingExampleAudio}
                wordTakes={wordTakes}
                selectedWordTakeId={selectedWordTakeId}
                wordAudioLoading={wordAudioLoading}
                wordAudioError={wordAudioError}
                wordModelOverride={wordModelOverride}
                wordSpeedOverride={wordSpeedOverride}
                exampleTakes={exampleTakes}
                selectedExampleTakeId={selectedExampleTakeId}
                exampleAudioLoading={exampleAudioLoading}
                exampleAudioError={exampleAudioError}
                wordDownloadsSlot={{
                  dir: wordDownloads.dir,
                  filter: wordDownloads.filter,
                  files: wordDownloads.files,
                  selectedFileId: wordDownloads.selectedFileId,
                  loading: wordDownloads.loading,
                  error: wordDownloads.error,
                  onChangeFilter: (mode) => {
                    wordDownloads.setFilter(mode);
                    void wordDownloads.refresh(mode, {
                      autoSelectUs: mode === 'cambridge_audio',
                      targetWord: draft.fields.word,
                    });
                  },
                  onRescan: () =>
                    void wordDownloads.refresh(wordDownloads.filter, {
                      autoSelectUs: wordDownloads.filter === 'cambridge_audio',
                      targetWord: draft.fields.word,
                    }),
                  onSelectFile: wordDownloads.setSelectedFileId,
                  onDeleteFile: (id) => void wordDownloads.deleteFile(id),
                }}
                exampleDownloadsSlot={{
                  dir: exampleDownloads.dir,
                  filter: exampleDownloads.filter,
                  files: exampleDownloads.files,
                  selectedFileId: exampleDownloads.selectedFileId,
                  loading: exampleDownloads.loading,
                  error: exampleDownloads.error,
                  onChangeFilter: (mode) => {
                    exampleDownloads.setFilter(mode);
                    void exampleDownloads.refresh(mode);
                  },
                  onRescan: () => void exampleDownloads.refresh(exampleDownloads.filter),
                  onSelectFile: exampleDownloads.setSelectedFileId,
                  onDeleteFile: (id) => void exampleDownloads.deleteFile(id),
                }}
                onChangeField={(k, v) => draft.setField(k, v)}
                onChangeCustomValue={draft.setCustomValue}
                onLookup={() => void handleLookup(draft.fields.word)}
                onResetEditor={() => resetEditor(true)}
                onSelectPos={handleSelectPos}
                onGrabClipboardImage={() => void draft.grabClipboardImage()}
                onUploadImageDataUrl={(dataUrl, filename) =>
                  void draft.uploadImageDataUrl(dataUrl, filename)
                }
                onRemoveImage={() => void draft.removeImage()}
                onOpenSettings={() => setTab('settings')}
                onGenerateWordAudio={() => void handleGenerateWordAudio()}
                onSelectWordTake={setSelectedWordTakeId}
                onDeleteWordTake={(id) => void handleDeleteWordTake(id)}
                onChangeWordModelOverride={setWordModelOverride}
                onChangeWordSpeedOverride={setWordSpeedOverride}
                onGenerateExampleAudio={() => void handleGenerateExampleAudio()}
                onSelectExampleTake={setSelectedExampleTakeId}
                onDeleteExampleTake={(id) => void handleDeleteExampleTake(id)}
                onOpenElevenLabsWithWord={() => void handleOpenElevenLabsWithWord()}
                onOpenElevenLabsWithText={() => void handleOpenElevenLabsWithText()}
                onOpenGeminiModal={() => setGeminiModalOpen(true)}
              />

              <div className="lg:col-span-5 lg:sticky lg:top-[4.25rem] lg:h-[calc(100vh-9.75rem)]">
                <DictionaryViewer
                  lang={activeLang}
                  cambridgeMode={settings.cambridgeMode || 'english'}
                  word={draft.fields.word}
                  selectedPos={draft.fields.partOfSpeech}
                  currentReading={draft.fields.ipa}
                  loading={dictLoading}
                  autoSyncMessage={autoSyncMessage}
                  fallbackLoading={fallbackLoading}
                  lookup={dictData}
                  selectedSenseIds={selectedSenses.map((s) => s.id)}
                  onToggleSense={handleToggleCambridgeSense}
                  onClearSelectedSenses={handleClearSelectedSenses}
                  onUseExample={(ex, exVi) => {
                    const formattedExample = settings.gemini.boldTargetWord
                      ? autoBoldTargetWordInExample(ex, draft.fields.word, {
                          lang: activeLang,
                          pastForms: draft.fields.pastForms,
                        })
                      : ex;
                    draft.setField('exampleEn', formattedExample);
                    triggerFieldFlash('example_en');
                    const filledVi = Boolean(visibility.exampleVi && exVi && exVi.trim());
                    if (filledVi && exVi) {
                      draft.setField('exampleVi', exVi.trim());
                      triggerFieldFlash('example_vi');
                    }
                    showToast(
                      `Đã chèn câu ví dụ từ ${activeLangDef.primarySourceLabel} vào ${fieldLabels.exampleEn}${filledVi ? ` & ${fieldLabels.exampleVi}` : ''}.`,
                      'info',
                    );
                  }}
                  onSelectPos={handleSelectPos}
                  onSelectReading={(val, autoFields) => {
                    const formatted = activeLangDef.stripReadingSlashes
                      ? stripIpaSlashes(val)
                      : val;
                    if (formatted && languageHasField(activeLang, 'ipa')) {
                      draft.setField('ipa', formatted);
                    }
                    if (autoFields?.pastForms) draft.setField('pastForms', autoFields.pastForms);
                    if (autoFields?.hanja && languageHasField(activeLang, 'hanja')) {
                      draft.setField('hanja', autoFields.hanja);
                    }
                    if (autoFields?.furigana) {
                      draft.setField('furigana', autoFields.furigana);
                    } else if (languageHasField(activeLang, 'furigana')) {
                      const fg = buildJapaneseFurigana(draft.fields.word, formatted);
                      if (fg) draft.setField('furigana', fg);
                    }
                  }}
                  onRefresh={() => void handleLookup(draft.fields.word, true)}
                  onLoadFallback={() => void handleLoadFallbackDictionary()}
                  onSyncOxford={() =>
                    triggerDictAutoSync(
                      'oxford',
                      draft.fields.word.trim(),
                      dictData?.secondaryUrl || '',
                      true,
                    )
                  }
                  onChangeCambridgeMode={
                    activeLang === 'en' ? (mode) => void handleChangeCambridgeMode(mode) : undefined
                  }
                  selectedImageUrl={draft.cardImage?.sourceUrl ?? null}
                  selectingImageUrl={selectingDictImageUrl}
                  onSelectImage={(img) => void handleSelectDictionaryImage(img)}
                  onUseSynonyms={(list) => {
                    draft.setField('synonyms', list.join(', '));
                    showToast('Đã điền từ đồng nghĩa vào thẻ.', 'info');
                  }}
                  onUseAntonyms={(list) => {
                    draft.setField('antonyms', list.join(', '));
                    showToast('Đã điền từ trái nghĩa vào thẻ.', 'info');
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      {tab !== 'settings' && (
        <StickyActionDock
          ankiDecks={ankiDecks}
          activeDeck={activeDeck}
          mappingPresets={activeProfile.mappingPresets ?? []}
          activeMappingPresetId={activeProfile.activeMappingPresetId ?? ''}
          savingCard={savingCard}
          onChangeTargetDeck={setTargetDeck}
          onSelectMappingPreset={(id) => void handleSelectMappingPreset(id)}
          onOpenSettings={() => setTab('settings')}
          onOpenPreview={() => setPreviewOpen(true)}
          onSaveCard={() => void handleSaveCard()}
        />
      )}

      <CardPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        deckName={activeDeck}
        word={draft.fields.word}
        formattedPos={visibility.pos ? formattedPosPreview || draft.fields.partOfSpeech : ''}
        ipa={visibility.ipa ? draft.fields.ipa : ''}
        typeAnswer={visibility.typeAnswer ? draft.fields.typeAnswer : ''}
        pastForms={visibility.pastForms ? draft.fields.pastForms : ''}
        furigana={visibility.furigana ? draft.fields.furigana : ''}
        hanja={visibility.hanja ? draft.fields.hanja : ''}
        wordVi={visibility.wordVi ? draft.fields.wordVi : ''}
        synonyms={visibility.synonyms ? draft.fields.synonyms : ''}
        antonyms={visibility.antonyms ? draft.fields.antonyms : ''}
        definition={visibility.definition ? draft.fields.definition : ''}
        exampleEn={visibility.exampleEn ? draft.fields.exampleEn : ''}
        exampleVi={visibility.exampleVi ? draft.fields.exampleVi : ''}
        imageUrl={visibility.image ? (draft.cardImage?.url ?? null) : null}
        hasWordAudio={
          visibility.wordAudio && Boolean(hasWordAudioSelected || existingWordAudio.trim())
        }
        hasExampleAudio={
          visibility.exampleAudio &&
          Boolean(
            (settings.exampleAudioSource === 'edge_tts' ||
            settings.exampleAudioSource === 'elevenlabs_api'
              ? selectedExampleTakeId
              : exampleDownloads.selectedFileId) || existingExampleAudio.trim(),
          )
        }
        customFields={activeProfile.customFields ?? []}
        customValues={draft.fields.customValues}
        typeAnswerLabel={fieldLabels.typeAnswer}
        pastFormsLabel={fieldLabels.pastForms}
        furiganaLabel={fieldLabels.furigana}
        hanjaLabel={fieldLabels.hanja}
        wordViLabel={fieldLabels.wordVi}
        synonymsLabel={fieldLabels.synonyms}
        antonymsLabel={fieldLabels.antonyms}
        definitionLabel={fieldLabels.definition}
        wordAudioLabel={fieldLabels.wordAudio}
        exampleAudioLabel={fieldLabels.exampleAudio}
      />

      <GeminiExamplesModal
        open={geminiModalOpen}
        lang={activeLang}
        word={draft.fields.word}
        pos={draft.fields.partOfSpeech}
        definition={draft.fields.definition}
        defaultModel={settings.gemini?.model || DEFAULT_GEMINI_MODEL}
        defaultPromptTemplate={activeProfile.geminiPrompt || activeLangDef.defaultGeminiPrompt}
        exampleCount={settings.gemini?.exampleCount || 4}
        hasApiKey={Boolean(settings.gemini?.hasApiKey)}
        targetFieldLabel={fieldLabels.exampleEn}
        viFieldLabel={fieldLabels.exampleVi}
        onClose={() => setGeminiModalOpen(false)}
        onApplyExample={(pair, mode) => {
          if (mode === 'replace_target') {
            draft.setField('exampleEn', pair.target);
            triggerFieldFlash('example_en');
            showToast(`Đã chèn câu ví dụ (${activeLangDef.shortLabel}) từ Gemini AI.`, 'success');
            setGeminiModalOpen(false);
          } else if (mode === 'append_both') {
            draft.setField('exampleEn', (prev) =>
              prev.trim() ? `${prev.trim()}\n${pair.target}` : pair.target,
            );
            triggerFieldFlash('example_en');
            if (pair.vi) {
              draft.setField('exampleVi', (prev) =>
                prev.trim() ? `${prev.trim()}\n${pair.vi}` : pair.vi,
              );
              triggerFieldFlash('example_vi');
            }
            showToast(
              `Đã nối thêm cặp câu ví dụ (${activeLangDef.shortLabel} – VI) vào thẻ.`,
              'success',
            );
          } else {
            draft.setField('exampleEn', pair.target);
            triggerFieldFlash('example_en');
            if (pair.vi) {
              draft.setField('exampleVi', pair.vi);
              triggerFieldFlash('example_vi');
            }
            showToast(
              `Đã chọn cặp câu ví dụ (${activeLangDef.shortLabel} – VI) từ Gemini AI.`,
              'success',
            );
            setGeminiModalOpen(false);
          }
        }}
        onSavePromptAndModelDefault={async (nextModel, nextPrompt) => {
          try {
            const updated = await api.saveSettings({
              gemini: {
                ...settings.gemini,
                model: nextModel,
                apiKey: '',
              },
              languageProfiles: {
                ...settings.languageProfiles,
                [activeLang]: {
                  ...activeProfile,
                  geminiPrompt: nextPrompt,
                },
              },
            });
            setSettings(updated);
            showToast('Đã lưu Prompt & Mô hình Gemini làm mặc định.', 'success');
          } catch (err) {
            showToast(
              err instanceof Error ? err.message : 'Không lưu được cấu hình mặc định.',
              'error',
            );
          }
        }}
        onOpenDeepSettings={() => {
          setGeminiModalOpen(false);
          setSettingsSection('gemini');
          setTab('settings');
        }}
      />
    </div>
  );
}

export default App;
