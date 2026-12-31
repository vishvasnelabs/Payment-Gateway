/**
 * Client for the Nelabs platform API.
 *
 * The only way the BFF reaches the platform. Every call carries the platform
 * credential; nothing here ever reaches a browser.
 *
 * Failures are classified rather than flattened, because the difference decides
 * what a merchant is shown: a 4xx is a definite refusal we can explain, anything
 * else is an unknown outcome that must not be rendered as "failed".
 */

export class UpstreamRefused extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "UpstreamRefused";
  }
}

export class UpstreamUnknown extends Error {
  constructor(readonly reason: "timeout" | "network" | "server", message: string) {
    super(message);
    this.name = "UpstreamUnknown";
  }
}

export interface PlatformClient {
  get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
}

export function createPlatformClient(opts: {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}): PlatformClient {
  const doFetch = opts.fetchImpl ?? fetch;

  const call = async <T>(method: "GET" | "POST", path: string, body?: unknown, query?: Record<string, string | number | undefined>): Promise<T> => {
    const url = new URL(`${opts.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

    let response: Response;
    try {
      response = await doFetch(url.toString(), {
        method,
        headers: {
          // The platform authenticates with X-Api-Key. Sending Authorization:Bearer
          // looks correct and returns 401 - a mistake worth naming once.
          "x-api-key": opts.apiKey,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      const aborted = error instanceof Error && error.name === "AbortError";
      throw new UpstreamUnknown(
        aborted ? "timeout" : "network",
        aborted ? `platform did not answer within ${opts.timeoutMs}ms` : "platform unreachable",
      );
    }
    clearTimeout(timer);

    const text = await response.text();
    let parsed: unknown = undefined;
    if (text) {
      try { parsed = JSON.parse(text); } catch { parsed = undefined; }
    }

    if (response.ok) return parsed as T;

    if (response.status >= 400 && response.status < 500) {
      const body = (parsed ?? {}) as { error?: string; message?: string };
      throw new UpstreamRefused(response.status, body.error ?? "refused", body.message ?? "request refused");
    }

    // 5xx is not a refusal; it is an absence of information.
    throw new UpstreamUnknown("server", `platform returned ${response.status}`);
  };

  return {
    get: (path, query) => call("GET", path, undefined, query),
    post: (path, body) => call("POST", path, body),
  };
}
