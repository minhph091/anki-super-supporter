import crypto from 'node:crypto';
import {
  cleanTextForTts,
  DEFAULT_ELEVENLABS_API_CONFIG,
  DEFAULT_ELEVENLABS_MODEL,
  ELEVENLABS_BUILTIN_MODELS,
  isSupportedLanguage,
  slugifyFilename,
  type AppSettings,
  type AudioTake,
  type AudioTakeKind,
  type ElevenLabsModelOption,
  type ElevenLabsVoiceItem,
  type ElevenLabsVoicesResponse,
  type LanguageCode,
} from '@ass/shared';
import { getStoredElevenLabsApiKey, saveAudioTake } from '../store.js';
import { cleanSecretValue } from '../vault.js';

const ELEVENLABS_API_BASE = 'https://api.elevenlabs.io';

function resolveElevenLabsKey(explicitKey?: string): string {
  const explicit = explicitKey ? cleanSecretValue(explicitKey) : '';
  return explicit || getStoredElevenLabsApiKey();
}

function describeNetworkError(err: unknown): Error {
  if (!(err instanceof Error)) {
    return new Error(`ElevenLabs API: ${String(err)}`);
  }
  const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
  const detail = cause?.code
    ? `${cause.code}${cause.message ? ` (${cause.message})` : ''}`
    : cause?.message || err.message;
  return new Error(
    `ElevenLabs API: không thể kết nối mạng (${detail}). Kiểm tra Internet, VPN hoặc tường lửa.`,
  );
}

function parseElevenLabsErrorDetail(rawText: string, status: number, fallback: string): string {
  try {
    const json = JSON.parse(rawText) as {
      detail?: string | { message?: string; status?: string };
      message?: string;
    };
    if (typeof json.detail === 'string' && json.detail.trim()) return json.detail.trim();
    if (json.detail && typeof json.detail === 'object' && json.detail.message) {
      return json.detail.message;
    }
    if (json.message) return json.message;
  } catch {
    // plain text fallback
  }
  return rawText.trim() || `${status} ${fallback}`.trim();
}

interface RawElevenVoice {
  voice_id?: string;
  name?: string;
  category?: string;
  description?: string;
  preview_url?: string;
  labels?: Record<string, string>;
}

function mapRawVoices(rawVoices: RawElevenVoice[]): ElevenLabsVoiceItem[] {
  const seen = new Set<string>();
  const items: ElevenLabsVoiceItem[] = [];

  for (const v of rawVoices) {
    const voiceId = (v.voice_id || '').trim();
    const name = (v.name || '').trim();
    if (!voiceId || !name || seen.has(voiceId)) continue;
    seen.add(voiceId);

    const category = (v.category || 'personal').trim().toLowerCase();
    const isPersonal = category !== 'premade';

    items.push({
      voiceId,
      name,
      category,
      ...(v.description ? { description: v.description.trim() } : {}),
      ...(v.preview_url ? { previewUrl: v.preview_url.trim() } : {}),
      ...(v.labels && typeof v.labels === 'object' ? { labels: v.labels } : {}),
      isPersonal,
    });
  }

  // Personal / saved / cloned / professional voices appear first, then premade
  const categoryRank = (cat: string) => {
    if (cat === 'cloned' || cat === 'professional' || cat === 'generated') return 0;
    if (cat !== 'premade') return 1;
    return 2;
  };

  items.sort((a, b) => categoryRank(a.category) - categoryRank(b.category) || a.name.localeCompare(b.name));
  return items;
}

export async function fetchElevenLabsVoices(
  explicitApiKey?: string,
): Promise<ElevenLabsVoicesResponse> {
  const apiKey = resolveElevenLabsKey(explicitApiKey);
  if (!apiKey) {
    return {
      ok: false,
      voices: [],
      models: ELEVENLABS_BUILTIN_MODELS,
      verifiedWithApi: false,
      error:
        'Chưa có ElevenLabs API Key. Hãy nhập và lưu API Key (đã bật quyền Read Voices & Text-to-Speech).',
    };
  }

  let voices: ElevenLabsVoiceItem[] = [];
  try {
    // Prefer /v2/voices?page_size=100 (supports personal Voice Library with voices_read permission)
    let res = await fetch(`${ELEVENLABS_API_BASE}/v2/voices?page_size=100`, {
      headers: {
        'xi-api-key': apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 404 || res.status === 405) {
      res = await fetch(`${ELEVENLABS_API_BASE}/v1/voices`, {
        headers: {
          'xi-api-key': apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(15000),
      });
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        voices: [],
        models: ELEVENLABS_BUILTIN_MODELS,
        verifiedWithApi: false,
        error: `ElevenLabs API lỗi (${res.status}): ${parseElevenLabsErrorDetail(errText, res.status, res.statusText)}`,
      };
    }

    const payload = (await res.json()) as { voices?: RawElevenVoice[] };
    voices = mapRawVoices(payload.voices ?? []);
  } catch (err) {
    return {
      ok: false,
      voices: [],
      models: ELEVENLABS_BUILTIN_MODELS,
      verifiedWithApi: false,
      error: describeNetworkError(err).message,
    };
  }

  // Optionally fetch models list (ignore if scoped API key lacks models_read)
  const modelsMap = new Map<string, ElevenLabsModelOption>(
    ELEVENLABS_BUILTIN_MODELS.map((m) => [m.id, m]),
  );
  try {
    const mRes = await fetch(`${ELEVENLABS_API_BASE}/v1/models`, {
      headers: { 'xi-api-key': apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (mRes.ok) {
      const rawModels = (await mRes.json()) as Array<{
        model_id?: string;
        name?: string;
        description?: string;
        can_do_text_to_speech?: boolean;
      }>;
      if (Array.isArray(rawModels)) {
        for (const m of rawModels) {
          const id = (m.model_id || '').trim();
          if (!id || m.can_do_text_to_speech === false) continue;
          if (!modelsMap.has(id)) {
            modelsMap.set(id, {
              id,
              name: m.name?.trim() || id,
              description: m.description?.trim() || 'Model từ ElevenLabs API',
            });
          }
        }
      }
    }
  } catch {
    // ignore optional models fetch error
  }

  return {
    ok: true,
    voices,
    models: Array.from(modelsMap.values()),
    verifiedWithApi: true,
  };
}

export async function synthesizeElevenLabsBuffer(
  apiKey: string,
  opts: {
    text: string;
    voiceId: string;
    modelId?: string;
    stability?: number;
    similarityBoost?: number;
    speed?: number;
  },
): Promise<Buffer> {
  const clean = cleanTextForTts(opts.text);
  if (!clean) {
    throw new Error('Nội dung cần đọc đang trống.');
  }
  const voiceId = opts.voiceId.trim();
  if (!voiceId) {
    throw new Error(
      'Chưa chọn giọng đọc trong ElevenLabs Voice Library. Hãy vào Cài đặt tải danh sách giọng và chọn giọng cho ngôn ngữ này.',
    );
  }

  const modelId = opts.modelId?.trim() || DEFAULT_ELEVENLABS_MODEL;
  const stability = Math.min(Math.max(opts.stability ?? 0.5, 0), 1);
  const similarityBoost = Math.min(Math.max(opts.similarityBoost ?? 0.75, 0), 1);
  const speed = Math.min(Math.max(opts.speed ?? 1.0, 0.7), 1.2);

  let response: Response;
  try {
    response = await fetch(
      `${ELEVENLABS_API_BASE}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: clean,
          model_id: modelId,
          voice_settings: {
            stability,
            similarity_boost: similarityBoost,
            speed,
          },
        }),
        signal: AbortSignal.timeout(30000),
      },
    );
  } catch (err) {
    throw describeNetworkError(err);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `ElevenLabs TTS lỗi (${response.status}): ${parseElevenLabsErrorDetail(errText, response.status, response.statusText)}`,
    );
  }

  const arr = await response.arrayBuffer();
  if (!arr || arr.byteLength === 0) {
    throw new Error('ElevenLabs API không trả về dữ liệu âm thanh.');
  }
  return Buffer.from(arr);
}

export interface ElevenLabsAudioGenerateInput {
  kind: AudioTakeKind;
  lang?: LanguageCode;
  text: string;
  voiceId?: string;
  voiceName?: string;
  modelId?: string;
  speed?: number;
  apiKey?: string;
}

export async function generateElevenLabsAudioTake(
  settings: AppSettings,
  input: ElevenLabsAudioGenerateInput,
): Promise<AudioTake> {
  const apiKey = resolveElevenLabsKey(input.apiKey || settings.elevenlabsApi?.apiKey);
  if (!apiKey) {
    throw new Error('Chưa cấu hình ElevenLabs API Key trong Cài đặt.');
  }

  const text = cleanTextForTts(input.text);
  if (!text) {
    throw new Error(
      input.kind === 'word'
        ? 'Trường từ vựng đang trống, không thể tạo âm thanh.'
        : 'Trường câu ví dụ đang trống, không thể tạo âm thanh.',
    );
  }

  const lang: LanguageCode = isSupportedLanguage(input.lang)
    ? input.lang
    : settings.activeLanguage;
  const cfg = settings.elevenlabsApi ?? DEFAULT_ELEVENLABS_API_CONFIG;
  const voiceId = input.voiceId?.trim() || cfg.voices?.[lang] || '';
  const voiceLabel = input.voiceName?.trim() || cfg.voiceNames?.[lang] || voiceId;
  const modelId = input.modelId?.trim() || cfg.modelId || DEFAULT_ELEVENLABS_MODEL;
  const speed = input.speed ?? cfg.speed ?? 1.0;

  const buffer = await synthesizeElevenLabsBuffer(apiKey, {
    text,
    voiceId,
    modelId,
    stability: cfg.stability,
    similarityBoost: cfg.similarityBoost,
    speed,
  });

  const shortId = crypto.randomBytes(4).toString('hex');
  const prefix = input.kind === 'word' ? 'word' : 'ex';
  const id = `${prefix}_${shortId}`;
  const filename = `ass_${prefix}_${slugifyFilename(text, prefix, 24)}_${shortId}.mp3`;

  const take: AudioTake = {
    id,
    kind: input.kind,
    provider: 'elevenlabs',
    voice: voiceLabel,
    model: modelId,
    text,
    url: `/api/audio/takes/${id}`,
    filename,
    createdAt: new Date().toISOString(),
    params: { speed },
  };

  return saveAudioTake(take, buffer);
}

export async function previewElevenLabsVoice(
  settings: AppSettings,
  input: {
    lang?: LanguageCode;
    voiceId?: string;
    modelId?: string;
    speed?: number;
    text?: string;
    apiKey?: string;
  },
): Promise<Buffer> {
  const apiKey = resolveElevenLabsKey(input.apiKey || settings.elevenlabsApi?.apiKey);
  if (!apiKey) {
    throw new Error('Chưa có ElevenLabs API Key để nghe thử giọng.');
  }
  const lang: LanguageCode = isSupportedLanguage(input.lang)
    ? input.lang
    : settings.activeLanguage;
  const cfg = settings.elevenlabsApi ?? DEFAULT_ELEVENLABS_API_CONFIG;
  const voiceId = input.voiceId?.trim() || cfg.voices?.[lang] || '';
  const modelId = input.modelId?.trim() || cfg.modelId || DEFAULT_ELEVENLABS_MODEL;
  const speed = input.speed ?? cfg.speed ?? 1.0;
  const defaultSample =
    lang === 'ja'
      ? '食べる'
      : lang === 'ko'
        ? '안녕하세요, 학교에 갑니다.'
        : lang === 'zh'
          ? '学习，我每天学习中文。'
          : 'resilient';

  return synthesizeElevenLabsBuffer(apiKey, {
    text: input.text?.trim() || defaultSample,
    voiceId,
    modelId,
    stability: cfg.stability,
    similarityBoost: cfg.similarityBoost,
    speed,
  });
}
