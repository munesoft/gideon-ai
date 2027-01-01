import { createServer, type IncomingHttpHeaders, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type Recorded = { method: string; url: string; headers: IncomingHttpHeaders; body: Record<string, unknown> };
export type Handler = (request: Recorded, response: ServerResponse, attempt: number) => void | Promise<void>;

/** A real local HTTP server standing in for a vendor, so tests exercise the same network path as production. */
export class MockProvider {
  private constructor(private readonly server: Server, readonly url: string, readonly requests: Recorded[]) {}

  static async start(...handlers: Handler[]): Promise<MockProvider> {
    const requests: Recorded[] = [];
    const server = createServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        const recorded = { method: incoming.method ?? "", url: incoming.url ?? "", headers: incoming.headers, body: text ? JSON.parse(text) as Record<string, unknown> : {} };
        requests.push(recorded);
        const handler = handlers[Math.min(requests.length, handlers.length) - 1];
        void handler?.(recorded, response, requests.length);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return new MockProvider(server, `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests);
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): Handler => (_request, response) => {
  response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));
};

/** Streams server-sent events, splitting the bytes at awkward places to prove the parser reassembles them. */
export const sse = (events: Array<unknown | string>, options: { done?: boolean; chunkSize?: number } = {}): Handler => async (_request, response) => {
  response.writeHead(200, { "content-type": "text/event-stream" });
  const text = events.map((event) => typeof event === "string" ? event : `data: ${JSON.stringify(event)}\n\n`).join("") + (options.done === false ? "" : "data: [DONE]\n\n");
  await writeChunks(response, text, options.chunkSize ?? 17);
  response.end();
};

export const ndjson = (lines: unknown[]): Handler => async (_request, response) => {
  response.writeHead(200, { "content-type": "application/x-ndjson" });
  await writeChunks(response, lines.map((line) => `${JSON.stringify(line)}\n`).join(""), 23);
  response.end();
};

async function writeChunks(response: ServerResponse, text: string, size: number): Promise<void> {
  const bytes = Buffer.from(text, "utf8");
  for (let offset = 0; offset < bytes.length; offset += size) {
    response.write(bytes.subarray(offset, offset + size));
    if (offset % (size * 8) === 0) await new Promise((resolve) => setImmediate(resolve));
  }
}
