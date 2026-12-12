import { FolderSearch, Library, Loader2, Play } from 'lucide-react';
import {
  DEFAULT_EDGE_TTS_CONFIG,
  EDGE_TTS_VOICES_BY_LANG,
  getLanguageDefinition,
  SUPPORTED_LANGUAGES,
  type AppSettings,
  type DownloadsFilterMode,
  type DownloadsScanResponse,
  type ExampleAudioSource,
  type LanguageCode,
} from '@ass/shared';
import { ElevenLabsApiPanel, type ElevenLabsPanelSharedProps } from './ElevenLabsApiPanel';

interface DownloadsSettingsSectionProps extends ElevenLabsPanelSharedProps {
  draft: AppSettings;
  editingLang: LanguageCode;
  scanCheck: DownloadsScanResponse | null;
  checkingFolder: boolean;
  previewingEdgeVoice?: boolean;
  onChangeDraft: (next: AppSettings) => void;
  onChangeEditingLang: (lang: LanguageCode) => void;
  onCheckDownloadsFolder: () => void;
  onPreviewEdgeVoice?: (lang: LanguageCode) => void;
}

export function DownloadsSettingsSection({
  draft,
  editingLang,
  scanCheck,
  checkingFolder,
  previewingEdgeVoice = false,
  onChangeDraft,
  onChangeEditingLang,
  onCheckDownloadsFolder,
  onPreviewEdgeVoice,
  elevenKeyInput,
  showElevenKey,
  editingElevenKey,
  savingElevenKey,
  elevenVoices,
  elevenModels,
  loadingElevenVoices,
  elevenVerified,
  previewingElevenVoice,
  onChangeElevenKeyInput,
  onToggleShowElevenKey,
  onSetEditingElevenKey,
  onSaveElevenKeyNow,
  onDeleteElevenKey,
  onLoadElevenVoices,
  onPreviewElevenVoice,
}: DownloadsSettingsSectionProps) {
  const edgeCfg = draft.edgeTts ?? DEFAULT_EDGE_TTS_CONFIG;
  const editingLangDef = getLanguageDefinition(editingLang);
  const edgeVoicesForLang = EDGE_TTS_VOICES_BY_LANG[editingLang] ?? EDGE_TTS_VOICES_BY_LANG.en;
  const activeEdgeVoice =
    edgeCfg.voices?.[editingLang] || DEFAULT_EDGE_TTS_CONFIG.voices[editingLang];

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
        <div>
          <h2 className="text-base font-bold text-slate-900">Âm thanh Câu ví dụ</h2>
          <p className="text-xs text-slate-500">
            Chọn ElevenLabs API (v4), Microsoft Edge TTS tự động (miễn phí) hoặc quét file từ thư mục Downloads.
          </p>
        </div>
        {draft.exampleAudioSource === 'elevenlabs_api' ? (
          <button
            type="button"
            onClick={onLoadElevenVoices}
            disabled={loadingElevenVoices || (!draft.elevenlabsApi?.hasApiKey && !elevenKeyInput.trim())}
            className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700 transition hover:bg-violet-100 disabled:opacity-50"
          >
            {loadingElevenVoices ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Library className="h-3.5 w-3.5" />
            )}
            Tải Voice Library
          </button>
        ) : draft.exampleAudioSource === 'edge_tts' ? (
          onPreviewEdgeVoice && (
            <button
              type="button"
              onClick={() => onPreviewEdgeVoice(editingLang)}
              disabled={previewingEdgeVoice}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700 transition hover:bg-teal-100 disabled:opacity-50"
            >
              {previewingEdgeVoice ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              Nghe thử Edge ({editingLangDef.shortLabel})
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={onCheckDownloadsFolder}
            disabled={checkingFolder}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
          >
            {checkingFolder ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderSearch className="h-3.5 w-3.5" />
            )}
            Kiểm tra thư mục
          </button>
        )}
      </div>

      {/* Example Audio Source Switcher */}
      <div className="mt-4">
        <label className="block text-xs font-semibold text-slate-700">
          Nguồn âm thanh câu ví dụ
        </label>
        <div className="mt-1.5 grid gap-2.5 sm:grid-cols-3">
          {(
            [
              {
                value: 'elevenlabs_api',
                title: 'ElevenLabs API (v4)',
                desc: 'Tạo trực tiếp qua API v4 từ Voice Library cá nhân.',
              },
              {
                value: 'elevenlabs_downloads',
                title: 'ElevenLabs · Downloads',
                desc: 'Tự động quét file âm thanh tải về từ thư mục Downloads.',
              },
              {
                value: 'edge_tts',
                title: 'Microsoft Edge TTS',
                desc: 'Miễn phí, tự động tạo audio câu ví dụ ngay khi có nội dung.',
              },
            ] as Array<{ value: ExampleAudioSource; title: string; desc: string }>
          ).map((opt) => {
            const active = draft.exampleAudioSource === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChangeDraft({ ...draft, exampleAudioSource: opt.value })}
                className={`rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/12'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{opt.title}</span>
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      active ? 'bg-emerald-600' : 'bg-slate-200'
                    }`}
                  />
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{opt.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {draft.exampleAudioSource === 'elevenlabs_api' ? (
        <ElevenLabsApiPanel
          draft={draft}
          editingLang={editingLang}
          context="example"
          elevenKeyInput={elevenKeyInput}
          showElevenKey={showElevenKey}
          editingElevenKey={editingElevenKey}
          savingElevenKey={savingElevenKey}
          elevenVoices={elevenVoices}
          elevenModels={elevenModels}
          loadingElevenVoices={loadingElevenVoices}
          elevenVerified={elevenVerified}
          previewingElevenVoice={previewingElevenVoice}
          onChangeDraft={onChangeDraft}
          onChangeEditingLang={onChangeEditingLang}
          onChangeElevenKeyInput={onChangeElevenKeyInput}
          onToggleShowElevenKey={onToggleShowElevenKey}
          onSetEditingElevenKey={onSetEditingElevenKey}
          onSaveElevenKeyNow={onSaveElevenKeyNow}
          onDeleteElevenKey={onDeleteElevenKey}
          onLoadElevenVoices={onLoadElevenVoices}
          onPreviewElevenVoice={onPreviewElevenVoice}
        />
      ) : draft.exampleAudioSource === 'edge_tts' ? (
        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
              {SUPPORTED_LANGUAGES.map((code) => {
                const def = getLanguageDefinition(code);
                const active = editingLang === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onChangeEditingLang(code)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      active
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {def.shortLabel} · {def.name}
                  </button>
                );
              })}
            </div>

            {draft.wordAudioSource !== 'edge_tts' && (
              <button
                type="button"
                onClick={() =>
                  onChangeDraft({
                    ...draft,
                    wordAudioSource: 'edge_tts',
                    edgeTts: {
                      ...edgeCfg,
                      autoGenerateWord: true,
                      autoGenerateExample: true,
                    },
                  })
                }
                className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-700 transition hover:bg-teal-100"
              >
                + Bật Edge TTS cho cả Từ vựng
              </button>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Giọng đọc Edge TTS ({editingLangDef.name})
              </label>
              <select
                value={activeEdgeVoice}
                onChange={(e) =>
                  onChangeDraft({
                    ...draft,
                    edgeTts: {
                      ...edgeCfg,
                      voices: {
                        ...edgeCfg.voices,
                        [editingLang]: e.target.value,
                      },
                    },
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:ring-3 focus:ring-emerald-500/12 focus:outline-none"
              >
                {edgeVoicesForLang.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.gender === 'Female' ? 'Nữ' : 'Nam'}) — {v.id}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700">
                  Tốc độ đọc (Edge TTS)
                </label>
                <span className="font-mono text-xs font-semibold text-emerald-700">
                  {edgeCfg.rate.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.25}
                step={0.05}
                value={edgeCfg.rate}
                onChange={(e) =>
                  onChangeDraft({
                    ...draft,
                    edgeTts: {
                      ...edgeCfg,
                      rate: Number(e.target.value),
                    },
                  })
                }
                className="mt-3 w-full accent-emerald-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-2.5 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={edgeCfg.autoGenerateExample}
                  onChange={(e) =>
                    onChangeDraft({
                      ...draft,
                      edgeTts: {
                        ...edgeCfg,
                        autoGenerateExample: e.target.checked,
                      },
                    })
                  }
                  className="rounded accent-emerald-600"
                />
                Tự động tạo audio câu ví dụ ngay khi có dữ liệu
              </label>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">
                Đường dẫn thư mục Downloads
              </label>
              <input
                type="text"
                placeholder="VD: C:\Users\TenBan\Downloads"
                value={draft.elevenlabsDownloads.downloadsDir}
                onChange={(e) =>
                  onChangeDraft({
                    ...draft,
                    elevenlabsDownloads: {
                      ...draft.elevenlabsDownloads,
                      downloadsDir: e.target.value,
                    },
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm focus:border-emerald-500 focus:ring-3 focus:ring-emerald-500/12 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Bộ lọc file mặc định
              </label>
              <select
                value={draft.elevenlabsDownloads.filterMode}
                onChange={(e) =>
                  onChangeDraft({
                    ...draft,
                    elevenlabsDownloads: {
                      ...draft.elevenlabsDownloads,
                      filterMode: e.target.value as DownloadsFilterMode,
                    },
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:ring-3 focus:ring-emerald-500/12 focus:outline-none"
              >
                <option value="elevenlabs_only">Chỉ file ElevenLabs</option>
                <option value="all_audio">Tất cả file audio (.mp3, .wav, .m4a...)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Số file mới nhất hiển thị tối đa
              </label>
              <input
                type="number"
                min={5}
                max={50}
                value={draft.elevenlabsDownloads.maxFiles}
                onChange={(e) =>
                  onChangeDraft({
                    ...draft,
                    elevenlabsDownloads: {
                      ...draft.elevenlabsDownloads,
                      maxFiles: Number(e.target.value) || 15,
                    },
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:ring-3 focus:ring-emerald-500/12 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={draft.elevenlabsDownloads.deleteSourceAfterSave}
                  onChange={(e) =>
                    onChangeDraft({
                      ...draft,
                      elevenlabsDownloads: {
                        ...draft.elevenlabsDownloads,
                        deleteSourceAfterSave: e.target.checked,
                      },
                    })
                  }
                  className="rounded accent-emerald-600"
                />
                Tự xóa file gốc sau khi lưu vào Anki
              </label>
            </div>
          </div>

          {scanCheck && (
            <div
              className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
                scanCheck.error
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              {scanCheck.error ? (
                <p>✗ {scanCheck.error}</p>
              ) : (
                <p>
                  ✓ Đọc thư mục <code className="font-mono">{scanCheck.dir}</code> thành công — tìm thấy{' '}
                  <strong>{scanCheck.files.length}</strong> file audio phù hợp.
                  {scanCheck.files[0] && (
                    <>
                      {' '}
                      Mới nhất: <code className="font-mono">{scanCheck.files[0].filename}</code>
                    </>
                  )}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
