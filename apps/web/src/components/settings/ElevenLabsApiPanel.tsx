import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Library,
  Loader2,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import {
  DEFAULT_ELEVENLABS_API_CONFIG,
  DEFAULT_ELEVENLABS_MODEL,
  ELEVENLABS_BUILTIN_MODELS,
  getLanguageDefinition,
  SUPPORTED_LANGUAGES,
  type AppSettings,
  type ElevenLabsModelOption,
  type ElevenLabsVoiceItem,
  type LanguageCode,
} from '@ass/shared';

export interface ElevenLabsPanelSharedProps {
  elevenKeyInput: string;
  showElevenKey: boolean;
  editingElevenKey: boolean;
  savingElevenKey: boolean;
  elevenVoices: ElevenLabsVoiceItem[];
  elevenModels: ElevenLabsModelOption[];
  loadingElevenVoices: boolean;
  elevenVerified: boolean;
  previewingElevenVoice: boolean;
  onChangeElevenKeyInput: (val: string) => void;
  onToggleShowElevenKey: () => void;
  onSetEditingElevenKey: (editing: boolean) => void;
  onSaveElevenKeyNow: () => void;
  onDeleteElevenKey: () => void;
  onLoadElevenVoices: () => void;
  onPreviewElevenVoice: (lang: LanguageCode, voiceId?: string) => void;
}

interface ElevenLabsApiPanelProps extends ElevenLabsPanelSharedProps {
  draft: AppSettings;
  editingLang: LanguageCode;
  context: 'word' | 'example';
  onChangeDraft: (next: AppSettings) => void;
  onChangeEditingLang: (lang: LanguageCode) => void;
}

function getCategoryBadge(category: string): { label: string; isPersonal: boolean; cls: string } {
  const norm = (category || '').toLowerCase();
  if (norm === 'cloned') {
    return { label: 'Cloned', isPersonal: true, cls: 'bg-violet-100 text-violet-800 border-violet-200' };
  }
  if (norm === 'professional') {
    return { label: 'Pro Voice', isPersonal: true, cls: 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200' };
  }
  if (norm === 'generated') {
    return { label: 'Generated', isPersonal: true, cls: 'bg-indigo-100 text-indigo-800 border-indigo-200' };
  }
  if (norm === 'premade') {
    return { label: 'Premade', isPersonal: false, cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
  return {
    label: category || 'Library',
    isPersonal: norm !== 'premade',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  };
}

export function ElevenLabsApiPanel({
  draft,
  editingLang,
  context,
  elevenKeyInput,
  showElevenKey,
  editingElevenKey,
  savingElevenKey,
  elevenVoices,
  elevenModels,
  loadingElevenVoices,
  elevenVerified,
  previewingElevenVoice,
  onChangeDraft,
  onChangeEditingLang,
  onChangeElevenKeyInput,
  onToggleShowElevenKey,
  onSetEditingElevenKey,
  onSaveElevenKeyNow,
  onDeleteElevenKey,
  onLoadElevenVoices,
  onPreviewElevenVoice,
}: ElevenLabsApiPanelProps) {
  const [voiceSearch, setVoiceSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'personal' | 'premade'>('all');
  const [playingPreviewId, setPlayingPreviewId] = useState<string | null>(null);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);

  const cfg = draft.elevenlabsApi ?? DEFAULT_ELEVENLABS_API_CONFIG;
  const editingLangDef = getLanguageDefinition(editingLang);
  const activeVoiceId = cfg.voices?.[editingLang] ?? '';
  const activeVoiceName =
    cfg.voiceNames?.[editingLang] ||
    elevenVoices.find((v) => v.voiceId === activeVoiceId)?.name ||
    '';

  const mergedModels = useMemo(() => {
    const base = elevenModels.length > 0 ? elevenModels : ELEVENLABS_BUILTIN_MODELS;
    const exists = base.some((m) => m.id === cfg.modelId);
    if (!exists && cfg.modelId) {
      return [{ id: cfg.modelId, name: cfg.modelId, description: '' }, ...base];
    }
    return base;
  }, [elevenModels, cfg.modelId]);

  const personalCount = useMemo(
    () => elevenVoices.filter((v) => v.isPersonal ?? v.category.toLowerCase() !== 'premade').length,
    [elevenVoices],
  );

  const filteredVoices = useMemo(() => {
    const q = voiceSearch.trim().toLowerCase();
    return elevenVoices.filter((v) => {
      const isPersonal = v.isPersonal ?? v.category.toLowerCase() !== 'premade';
      if (categoryFilter === 'personal' && !isPersonal) return false;
      if (categoryFilter === 'premade' && isPersonal) return false;
      if (!q) return true;
      const haystack = [
        v.name,
        v.voiceId,
        v.category,
        v.description || '',
        ...Object.values(v.labels || {}),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [elevenVoices, voiceSearch, categoryFilter]);

  const updateElevenCfg = (patch: Partial<typeof cfg>) => {
    onChangeDraft({
      ...draft,
      elevenlabsApi: {
        ...cfg,
        ...patch,
      },
    });
  };

  const selectVoice = (voice: ElevenLabsVoiceItem) => {
    const baseVoiceNames: Record<LanguageCode, string> = {
      en: cfg.voiceNames?.en ?? '',
      ja: cfg.voiceNames?.ja ?? '',
      ko: cfg.voiceNames?.ko ?? '',
      zh: cfg.voiceNames?.zh ?? '',
    };
    updateElevenCfg({
      voices: {
        ...cfg.voices,
        [editingLang]: voice.voiceId,
      },
      voiceNames: {
        ...baseVoiceNames,
        [editingLang]: voice.name,
      },
    });
  };

  const playVoiceSample = async (voice: ElevenLabsVoiceItem) => {
    if (sampleAudioRef.current) {
      sampleAudioRef.current.pause();
      sampleAudioRef.current = null;
    }
    if (voice.previewUrl) {
      setPlayingPreviewId(voice.voiceId);
      try {
        const audio = new Audio(voice.previewUrl);
        sampleAudioRef.current = audio;
        audio.onended = () => setPlayingPreviewId(null);
        audio.onerror = () => setPlayingPreviewId(null);
        await audio.play();
        return;
      } catch {
        setPlayingPreviewId(null);
      }
    }
    onPreviewElevenVoice(editingLang, voice.voiceId);
  };

  const isWordContext = context === 'word';
  const showCrossEnable = isWordContext
    ? draft.exampleAudioSource !== 'elevenlabs_api'
    : draft.wordAudioSource !== 'elevenlabs_api';

  return (
    <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
      {/* Persistent Encrypted API Key Vault */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="block text-xs font-semibold text-slate-700">
            ElevenLabs API Key
          </label>
          <span className="text-[11px] text-slate-500">
            Cần bật quyền <code className="rounded bg-slate-100 px-1 font-mono text-[10px]">Voices (Read)</code> &amp;{' '}
            <code className="rounded bg-slate-100 px-1 font-mono text-[10px]">Text to Speech</code>
          </span>
        </div>

        {cfg.hasApiKey && !editingElevenKey ? (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-emerald-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Đã lưu an toàn:{' '}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono text-emerald-800">
                  {cfg.apiKeyMasked || 'sk_••••'}
                </code>
                {elevenVerified && (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] text-white">
                    Đã kết nối Voice Library
                  </span>
                )}
              </div>
              {cfg.storagePath && (
                <p className="mt-0.5 truncate font-mono text-[10px] text-emerald-700/80">
                  {cfg.storagePath}\vault.enc
                </p>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSetEditingElevenKey(true)}
                className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
              >
                Đổi Key
              </button>
              <button
                type="button"
                disabled={savingElevenKey}
                onClick={onDeleteElevenKey}
                className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                Xóa Key
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[240px] flex-1">
              <input
                type={showElevenKey ? 'text' : 'password'}
                placeholder="Dán ElevenLabs API Key (sk_...)"
                value={elevenKeyInput}
                onChange={(e) => onChangeElevenKeyInput(e.target.value)}
                className="w-full rounded-xl border border-slate-200 py-2 pr-9 pl-3 font-mono text-sm focus:border-violet-500 focus:ring-3 focus:ring-violet-500/12 focus:outline-none"
              />
              <button
                type="button"
                onClick={onToggleShowElevenKey}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                title={showElevenKey ? 'Ẩn key' : 'Hiện key'}
              >
                {showElevenKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <button
              type="button"
              disabled={savingElevenKey || !elevenKeyInput.trim()}
              onClick={onSaveElevenKeyNow}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
            >
              {savingElevenKey ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              Lưu Key &amp; Tải Voice Library
            </button>

            {cfg.hasApiKey && (
              <button
                type="button"
                onClick={() => {
                  onSetEditingElevenKey(false);
                  onChangeElevenKeyInput('');
                }}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Hủy
              </button>
            )}
          </div>
        )}
      </div>

      {/* Language Switcher + Quick cross-enable */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
          {SUPPORTED_LANGUAGES.map((code) => {
            const def = getLanguageDefinition(code);
            const active = editingLang === code;
            const hasVoice = Boolean(cfg.voices?.[code]);
            return (
              <button
                key={code}
                type="button"
                onClick={() => onChangeEditingLang(code)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                {def.shortLabel} · {def.name}
                {hasVoice && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      active ? 'bg-emerald-400' : 'bg-emerald-500'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {showCrossEnable && (
          <button
            type="button"
            onClick={() =>
              onChangeDraft({
                ...draft,
                ...(isWordContext
                  ? { exampleAudioSource: 'elevenlabs_api' }
                  : { wordAudioSource: 'elevenlabs_api' }),
              })
            }
            className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 transition hover:bg-violet-100"
          >
            {isWordContext
              ? '+ Dùng ElevenLabs API cho cả Câu ví dụ'
              : '+ Dùng ElevenLabs API cho cả Từ vựng'}
          </button>
        )}
      </div>

      {/* Model & Sliders */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-slate-700">
            Model ElevenLabs (Mặc định: Eleven v4)
          </label>
          <select
            value={cfg.modelId || DEFAULT_ELEVENLABS_MODEL}
            onChange={(e) => updateElevenCfg({ modelId: e.target.value })}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-violet-500 focus:ring-3 focus:ring-violet-500/12 focus:outline-none"
          >
            {mergedModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.id}){m.description ? ` — ${m.description}` : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-700">Tốc độ đọc (Speed)</label>
            <span className="rounded bg-violet-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-violet-700">
              {(cfg.speed ?? 1.0).toFixed(2)}x
            </span>
          </div>
          <input
            type="range"
            min={0.7}
            max={1.2}
            step={0.05}
            value={cfg.speed ?? 1.0}
            onChange={(e) => updateElevenCfg({ speed: Number(e.target.value) })}
            className="mt-2 w-full accent-violet-600"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold text-slate-700">Stability</label>
              <span className="font-mono text-[11px] font-semibold text-slate-600">
                {(cfg.stability ?? 0.5).toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={cfg.stability ?? 0.5}
              onChange={(e) => updateElevenCfg({ stability: Number(e.target.value) })}
              className="mt-2 w-full accent-violet-600"
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold text-slate-700">Similarity</label>
              <span className="font-mono text-[11px] font-semibold text-slate-600">
                {(cfg.similarityBoost ?? 0.75).toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={cfg.similarityBoost ?? 0.75}
              onChange={(e) => updateElevenCfg({ similarityBoost: Number(e.target.value) })}
              className="mt-2 w-full accent-violet-600"
            />
          </div>
        </div>
      </div>

      {/* Personal Voice Library Picker */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Library className="h-4 w-4 text-violet-600" />
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                Voice Library cá nhân — {editingLangDef.name}
              </h3>
              <p className="text-[11px] text-slate-500">
                {activeVoiceId ? (
                  <>
                    Đang chọn:{' '}
                    <strong className="text-violet-700">{activeVoiceName || activeVoiceId}</strong>{' '}
                    <code className="font-mono text-[10px] text-slate-400">({activeVoiceId})</code>
                  </>
                ) : (
                  'Chưa chọn giọng đọc cho ngôn ngữ này.'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onLoadElevenVoices}
              disabled={loadingElevenVoices || (!cfg.hasApiKey && !elevenKeyInput.trim())}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-violet-700 transition hover:bg-violet-50 disabled:opacity-50"
            >
              {loadingElevenVoices ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Tải Voice Library
            </button>

            <button
              type="button"
              onClick={() => onPreviewElevenVoice(editingLang, activeVoiceId || undefined)}
              disabled={
                previewingElevenVoice ||
                !activeVoiceId ||
                (!cfg.hasApiKey && !elevenKeyInput.trim())
              }
              title={`Nghe thử giọng đã chọn bằng model ${cfg.modelId || DEFAULT_ELEVENLABS_MODEL}`}
              className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-violet-700 disabled:opacity-50"
            >
              {previewingElevenVoice ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              Nghe thử v4
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        {elevenVoices.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={voiceSearch}
                onChange={(e) => setVoiceSearch(e.target.value)}
                placeholder="Tìm giọng theo tên, ngôn ngữ, accent..."
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`rounded-md px-2 py-1 transition ${
                  categoryFilter === 'all'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Tất cả ({elevenVoices.length})
              </button>
              <button
                type="button"
                onClick={() => setCategoryFilter('personal')}
                className={`rounded-md px-2 py-1 transition ${
                  categoryFilter === 'personal'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Cá nhân ({personalCount})
              </button>
              <button
                type="button"
                onClick={() => setCategoryFilter('premade')}
                className={`rounded-md px-2 py-1 transition ${
                  categoryFilter === 'premade'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Premade ({elevenVoices.length - personalCount})
              </button>
            </div>
          </div>
        )}

        {/* Voice List */}
        {elevenVoices.length > 0 ? (
          <div className="mt-2.5 max-h-60 space-y-1.5 overflow-y-auto pr-1">
            {filteredVoices.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">
                Không tìm thấy giọng nào khớp bộ lọc.
              </p>
            ) : (
              filteredVoices.map((voice) => {
                const selected = voice.voiceId === activeVoiceId;
                const badge = getCategoryBadge(voice.category);
                const labelSummary = [
                  voice.labels?.accent,
                  voice.labels?.gender,
                  voice.labels?.age,
                  voice.labels?.language,
                ]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <div
                    key={voice.voiceId}
                    onClick={() => selectVoice(voice)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectVoice(voice);
                      }
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                      selected
                        ? 'border-violet-500 bg-violet-50/80 ring-2 ring-violet-500/15'
                        : 'border-slate-200/80 bg-white hover:border-violet-300 hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {selected && <Check className="h-3.5 w-3.5 shrink-0 text-violet-600" />}
                        <span className="truncate text-xs font-bold text-slate-900">
                          {voice.name}
                        </span>
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {labelSummary && (
                          <span className="truncate text-[10px] text-slate-500">
                            {labelSummary}
                          </span>
                        )}
                      </div>
                      {voice.description && (
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                          {voice.description}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void playVoiceSample(voice);
                      }}
                      title={voice.previewUrl ? 'Nghe mẫu sẵn có' : 'Nghe thử qua API'}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-violet-300 hover:text-violet-700"
                    >
                      {playingPreviewId === voice.voiceId ? (
                        <Volume2 className="h-3 w-3 animate-pulse text-violet-600" />
                      ) : (
                        <Play className="h-3 w-3" />
                      )}
                      Mẫu
                    </button>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="mt-2.5 rounded-xl border border-dashed border-slate-200 bg-white/70 px-3 py-4 text-center text-xs text-slate-500">
            {cfg.hasApiKey
              ? 'Bấm "Tải Voice Library" để lấy danh sách giọng từ thư viện cá nhân ElevenLabs.'
              : 'Nhập và lưu ElevenLabs API Key ở trên để tải Voice Library cá nhân của bạn.'}
          </div>
        )}

        {/* Manual Voice ID fallback */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2.5">
          <label className="text-[11px] font-semibold text-slate-600">
            Hoặc nhập Voice ID ({editingLangDef.shortLabel}):
          </label>
          <input
            type="text"
            value={activeVoiceId}
            onChange={(e) =>
              updateElevenCfg({
                voices: {
                  ...cfg.voices,
                  [editingLang]: e.target.value.trim(),
                },
              })
            }
            placeholder="VD: 21m00Tcm4TlvDq8ikWAM"
            className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs focus:border-violet-500 focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}
