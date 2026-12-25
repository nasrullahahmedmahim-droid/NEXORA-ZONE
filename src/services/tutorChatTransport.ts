/** A failure before HTTP headers arrive is distinct from an AI/provider response. */
export class TutorConnectionError extends Error {
  readonly requestId: string;
  constructor(requestId: string) {
    super('The connection to NEXORA was interrupted. Please try again.');
    this.name = 'TutorConnectionError';
    this.requestId = requestId;
  }
}

/** Retry a dropped connection once, before any response stream has been received. */
export async function fetchTutorChat(
  body: string, requestId: string, signal?: AbortSignal, retryConnection = false, fetcher: typeof fetch = fetch
): Promise<Response> {
  const options: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId },
    body,
    signal
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fetcher('/api/or/chat', options);
    } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
      if (!(error instanceof TypeError)) throw error;
      if (!retryConnection || attempt === 1) throw new TutorConnectionError(requestId);
      await new Promise<void>((resolve) => {
        if (signal?.aborted) { resolve(); return; }
        const onAbort = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, 400);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
      if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
    }
  }
  throw new TutorConnectionError(requestId);
}
