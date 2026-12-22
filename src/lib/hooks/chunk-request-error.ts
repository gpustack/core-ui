export class ChunkRequestError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly isNetworkError: boolean;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'ChunkRequestError';
    this.status = status;
    this.code = code;
    this.isNetworkError = status === undefined;
  }

  static async fromResponse(response: Response) {
    const fallback = `Request failed (HTTP ${response.status})`;
    const contentType = response.headers
      .get('content-type')
      ?.split(';')[0]
      ?.trim()
      .toLowerCase();
    if (contentType?.includes('json')) {
      const body = await response.json().catch(() => null);
      const code = body?.details?.code ?? body?.code;
      return new ChunkRequestError(
        typeof body?.message === 'string' && body.message.trim()
          ? body.message
          : fallback,
        response.status,
        typeof code === 'string' ? code : undefined
      );
    }
    // Older routes can send a short plain-text error. Do not expose proxy
    // pages, escape sequences or multiline diagnostics as API messages.
    if (contentType === 'text/plain') {
      const text = (await response.text().catch(() => '')).trim();
      if (text && text.length <= 512 && !/[<>\p{Cc}]/u.test(text)) {
        return new ChunkRequestError(text, response.status);
      }
    }
    return new ChunkRequestError(fallback, response.status);
  }

  static from(error: unknown) {
    return error instanceof ChunkRequestError
      ? error
      : new ChunkRequestError('Network request failed');
  }
}
