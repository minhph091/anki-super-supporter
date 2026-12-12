import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import type { LanguageCode } from '@ass/shared';
import { deleteAudioTake, getAudioTake, loadSettings } from '../store.js';
import { generateOpenAIWordAudio } from '../services/tts.js';
import { generateEdgeAudioTake, previewEdgeVoice } from '../services/edgeTts.js';
import { generateElevenLabsAudioTake } from '../services/elevenlabs.js';
import { sendAudioBuffer } from '../utils/http.js';

export async function registerAudioRoutes(app: FastifyInstance): Promise<void> {
  app.post<{
    Body: {
      text: string;
      provider?: 'openai' | 'edge' | 'elevenlabs';
      lang?: LanguageCode;
      model?: string;
      voice?: string;
      voiceName?: string;
      speed?: number;
      instructions?: string;
    };
  }>('/api/audio/word', async (req, reply) => {
    try {
      const settings = loadSettings();
      const effectiveProvider =
        req.body.provider ||
        (settings.wordAudioSource === 'edge_tts'
          ? 'edge'
          : settings.wordAudioSource === 'elevenlabs_api'
            ? 'elevenlabs'
            : 'openai');
      const take =
        effectiveProvider === 'edge'
          ? await generateEdgeAudioTake(settings, {
              kind: 'word',
              lang: req.body.lang,
              text: req.body.text,
              voice: req.body.voice,
              speed: req.body.speed,
            })
          : effectiveProvider === 'elevenlabs'
            ? await generateElevenLabsAudioTake(settings, {
                kind: 'word',
                lang: req.body.lang,
                text: req.body.text,
                voiceId: req.body.voice,
                voiceName: req.body.voiceName,
                modelId: req.body.model,
                speed: req.body.speed,
              })
            : await generateOpenAIWordAudio(settings, req.body);
      return take;
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Không tạo được âm thanh từ vựng.',
      });
    }
  });

  app.post<{
    Body: {
      text: string;
      provider?: 'edge' | 'elevenlabs';
      lang?: LanguageCode;
      model?: string;
      voice?: string;
      voiceName?: string;
      speed?: number;
    };
  }>('/api/audio/example', async (req, reply) => {
    try {
      const settings = loadSettings();
      const effectiveProvider =
        req.body.provider ||
        (settings.exampleAudioSource === 'elevenlabs_api' ? 'elevenlabs' : 'edge');
      const take =
        effectiveProvider === 'elevenlabs'
          ? await generateElevenLabsAudioTake(settings, {
              kind: 'example',
              lang: req.body.lang,
              text: req.body.text,
              voiceId: req.body.voice,
              voiceName: req.body.voiceName,
              modelId: req.body.model,
              speed: req.body.speed,
            })
          : await generateEdgeAudioTake(settings, {
              kind: 'example',
              lang: req.body.lang,
              text: req.body.text,
              voice: req.body.voice,
              speed: req.body.speed,
            });
      return take;
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Không tạo được âm thanh câu ví dụ.',
      });
    }
  });

  app.post<{
    Body: {
      lang?: LanguageCode;
      voice?: string;
      speed?: number;
      text?: string;
    };
  }>('/api/audio/edge/preview', async (req, reply) => {
    try {
      const settings = loadSettings();
      const buffer = await previewEdgeVoice(settings, req.body ?? {});
      return sendAudioBuffer(req, reply, buffer, 'audio/mpeg');
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Không nghe thử được giọng Edge TTS.',
      });
    }
  });

  app.get<{ Params: { id: string } }>('/api/audio/takes/:id', async (req, reply) => {
    const safeId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const take = getAudioTake(safeId);
    if (!take) {
      return reply.code(404).send({ error: 'Không tìm thấy bản thu âm tạm này.' });
    }
    const buffer = fs.readFileSync(take.filePath);
    return sendAudioBuffer(req, reply, buffer, 'audio/mpeg');
  });

  app.delete<{ Params: { id: string } }>('/api/audio/takes/:id', async (req) => {
    const safeId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
    return { deleted: deleteAudioTake(safeId) };
  });
}
