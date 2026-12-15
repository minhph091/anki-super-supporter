import path from 'node:path';
import {
  cleanupOldAudioTakes,
  loadSettings,
  saveTempImage,
} from '../store.js';
import {
  DownloadsFolderWatcher,
  getDefaultDownloadsDir,
  scanDownloadsAudio,
} from './downloadsScanner.js';
import { ClipboardImageWatcher } from './clipboardWatcher.js';
import { compressImageAdaptive } from './imageCompressor.js';
import {
  broadcastDownloadsUpdated,
  broadcastInboxImage,
  broadcastWordDownloadsUpdated,
  closeAllSseClients,
  getConnectedClientCount,
} from '../inboxHub.js';
import { replaceFilenameExtension } from '../utils/http.js';

const downloadsWatcher = new DownloadsFolderWatcher();
const wordDownloadsWatcher = new DownloadsFolderWatcher();
const clipboardWatcher = new ClipboardImageWatcher();
let periodicCleanupTimer: ReturnType<typeof setInterval> | null = null;
const CLEANUP_INTERVAL_MS = 1000 * 60 * 5; // Every 5 minutes

function normalizeDirKey(dir: string): string {
  const effective = (dir || '').trim() || getDefaultDownloadsDir();
  const resolved = path.resolve(effective);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function broadcastWordFolderScan(): void {
  const latest = loadSettings();
  if (latest.wordAudioSource !== 'folder_scan') return;
  // Never scan the general Downloads folder with 'cambridge_audio' filter!
  // Cambridge word audios live exclusively in TMP_CAMBRIDGE_AUDIO_DIR and are broadcast by syncBuffer.ts.
  const folderFilterMode =
    latest.wordAudioDownloads.filterMode === 'cambridge_audio'
      ? 'all_audio'
      : latest.wordAudioDownloads.filterMode;
  const scan = scanDownloadsAudio(latest.wordAudioDownloads.downloadsDir, {
    filterMode: folderFilterMode,
    maxFiles: latest.wordAudioDownloads.maxFiles,
    urlPrefix: '/api/word-downloads/audio',
  });
  broadcastWordDownloadsUpdated(scan);
}

export function syncDownloadsWatcher(): void {
  const s = loadSettings();
  const exampleDirKey = normalizeDirKey(s.elevenlabsDownloads.downloadsDir);
  const wordDirKey = normalizeDirKey(s.wordAudioDownloads.downloadsDir);
  const sharesSameFolder =
    s.wordAudioSource === 'folder_scan' &&
    Boolean(exampleDirKey) &&
    exampleDirKey === wordDirKey;

  downloadsWatcher.start(s.elevenlabsDownloads.downloadsDir, () => {
    const latest = loadSettings();
    const scan = scanDownloadsAudio(latest.elevenlabsDownloads.downloadsDir, {
      filterMode: latest.elevenlabsDownloads.filterMode,
      maxFiles: latest.elevenlabsDownloads.maxFiles,
      urlPrefix: '/api/downloads/audio',
    });
    broadcastDownloadsUpdated(scan);

    const latestExampleKey = normalizeDirKey(latest.elevenlabsDownloads.downloadsDir);
    const latestWordKey = normalizeDirKey(latest.wordAudioDownloads.downloadsDir);
    if (
      latest.wordAudioSource === 'folder_scan' &&
      Boolean(latestExampleKey) &&
      latestExampleKey === latestWordKey
    ) {
      broadcastWordFolderScan();
    }
  });

  if (s.wordAudioSource === 'folder_scan' && !sharesSameFolder) {
    wordDownloadsWatcher.start(s.wordAudioDownloads.downloadsDir, () => {
      broadcastWordFolderScan();
    });
  } else {
    wordDownloadsWatcher.stop();
  }
}

export function syncClipboardWatcher(): void {
  const s = loadSettings();
  if (s.autoClipboardImage) {
    clipboardWatcher.start((captured) => {
      // Only store background clipboard images when at least one Studio tab is open
      if (getConnectedClientCount() === 0) return;
      void compressImageAdaptive(captured.buffer, {
        fallbackExtension: path.extname(captured.filename),
      })
        .then((optimized) => {
          const meta = saveTempImage(optimized.compressedBytes, optimized.mimeType, {
            filename: replaceFilenameExtension(captured.filename, optimized.extension),
            sourceTitle: 'Clipboard',
          });
          broadcastInboxImage(meta);
        })
        .catch(() => {
          const meta = saveTempImage(captured.buffer, captured.mimeType, {
            filename: captured.filename,
            sourceTitle: 'Clipboard',
          });
          broadcastInboxImage(meta);
        });
    });
  } else {
    clipboardWatcher.stop();
  }
}

export function startAllWatchers(): void {
  syncDownloadsWatcher();
  syncClipboardWatcher();
  if (periodicCleanupTimer) clearInterval(periodicCleanupTimer);
  periodicCleanupTimer = setInterval(() => {
    cleanupOldAudioTakes();
  }, CLEANUP_INTERVAL_MS);
}

export function stopAllWatchers(): void {
  if (periodicCleanupTimer) {
    clearInterval(periodicCleanupTimer);
    periodicCleanupTimer = null;
  }
  closeAllSseClients();
  downloadsWatcher.stop();
  wordDownloadsWatcher.stop();
  clipboardWatcher.stop();
}
