/**
 * SIH26265 FDR Guardian AI - HTTP Route Integration Test Dispatcher
 *
 * Dispatches standard WHATWG Request objects to Next.js App Router route handlers,
 * exercising authentic HTTP semantics (request parsing, headers, status codes, JSON serialization).
 */

export interface DispatchOptions<P = Record<string, string>> {
  headers?: Record<string, string>;
  params?: P;
}

export interface DispatchedResponse<T = unknown> {
  status: number;
  statusText: string;
  headers: Headers;
  data: T;
  rawText: string;
}

export async function dispatchHttpRoute<T = unknown, P = Record<string, string>>(
  handler: (req: Request, context: { params: Promise<P> }) => Promise<Response>,
  method: string,
  url: string,
  body?: unknown,
  options?: DispatchOptions<P>
): Promise<DispatchedResponse<T>> {
  const headers = new Headers(options?.headers || {});
  if (body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const reqInit: RequestInit = {
    method,
    headers,
  };

  if (body !== undefined) {
    reqInit.body = typeof body === "string" ? body : JSON.stringify(body);
  }

  const request = new Request(url, reqInit);
  const paramsPromise = Promise.resolve((options?.params ?? {}) as P);

  const response = await handler(request, { params: paramsPromise });

  const rawText = await response.text();
  let data: T;
  try {
    data = JSON.parse(rawText) as T;
  } catch {
    data = rawText as unknown as T;
  }

  return {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
    data,
    rawText,
  };
}
