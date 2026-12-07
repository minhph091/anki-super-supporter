import { useEffect, useRef, useState } from 'react';
import type {
  DictionarySyncEvent,
  DownloadsScanResponse,
  InboxMessage,
  TempImageMedia,
} from '@ass/shared';

export interface SseInboxHandlers {
  onInbox: (msg: InboxMessage) => void;
  onInboxImage: (img: TempImageMedia) => void;
  onDictionarySync: (sync: DictionarySyncEvent) => void;
  onDownloadsUpdated: (scan: DownloadsScanResponse) => void;
  onWordDownloadsUpdated: (scan: DownloadsScanResponse) => void;
}

export function useSseInbox(handlers: SseInboxHandlers) {
  const [connected, setConnected] = useState(false);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;
    const sessionStartMs = Date.now();
    const seenInboxIds = new Set<string>();

    const deliverInbox = (msg: InboxMessage) => {
      if (!msg?.id || seenInboxIds.has(msg.id)) return;
      seenInboxIds.add(msg.id);
      handlersRef.current.onInbox(msg);
    };

    const catchUpMissedInbox = async () => {
      try {
        const res = await fetch('/api/inbox/history');
        if (!res.ok) return;
        const data = (await res.json()) as { messages?: InboxMessage[] };
        const list = Array.isArray(data.messages) ? data.messages : [];
        // Deliver any messages received since this tab started that were missed while SSE was disconnected
        const missed = list
          .filter((m) => {
            if (!m?.id || seenInboxIds.has(m.id)) return false;
            const ts = Date.parse(m.receivedAt || '');
            return Number.isFinite(ts) && ts >= sessionStartMs - 5000;
          })
          .reverse();
        for (const msg of missed) {
          deliverInbox(msg);
        }
      } catch {
        // ignore catch-up errors
      }
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== null) return;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        if (!disposed) connect();
      }, 2000);
    };

    const connect = () => {
      if (disposed) return;
      if (es) {
        es.close();
        es = null;
      }

      const nextEs = new EventSource('/api/inbox/stream');
      es = nextEs;

      nextEs.addEventListener('connected', () => {
        if (es !== nextEs) return;
        setConnected(true);
        void catchUpMissedInbox();
      });

      nextEs.onerror = () => {
        if (es !== nextEs) return;
        setConnected(false);
        if (nextEs.readyState === EventSource.CLOSED) {
          nextEs.close();
          es = null;
          scheduleReconnect();
        }
      };

      nextEs.addEventListener('inbox', (event) => {
        try {
          const msg = JSON.parse((event as MessageEvent).data) as InboxMessage;
          deliverInbox(msg);
        } catch {
          // ignore malformed event
        }
      });

      nextEs.addEventListener('inbox_image', (event) => {
        try {
          const img = JSON.parse((event as MessageEvent).data) as TempImageMedia;
          handlersRef.current.onInboxImage(img);
        } catch {
          // ignore malformed event
        }
      });

      nextEs.addEventListener('dictionary_sync', (event) => {
        try {
          const sync = JSON.parse((event as MessageEvent).data) as DictionarySyncEvent;
          handlersRef.current.onDictionarySync(sync);
        } catch {
          // ignore malformed event
        }
      });

      nextEs.addEventListener('downloads_updated', (event) => {
        try {
          const scan = JSON.parse((event as MessageEvent).data) as DownloadsScanResponse;
          handlersRef.current.onDownloadsUpdated(scan);
        } catch {
          // ignore malformed event
        }
      });

      nextEs.addEventListener('word_downloads_updated', (event) => {
        try {
          const scan = JSON.parse((event as MessageEvent).data) as DownloadsScanResponse;
          handlersRef.current.onWordDownloadsUpdated(scan);
        } catch {
          // ignore malformed event
        }
      });
    };

    connect();

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      if (!es || es.readyState === EventSource.CLOSED) {
        connect();
      } else {
        void catchUpMissedInbox();
      }
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      disposed = true;
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (es) {
        es.close();
        es = null;
      }
    };
  }, []);

  return connected;
}
