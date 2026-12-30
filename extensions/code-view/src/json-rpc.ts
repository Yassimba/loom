// The Language Server Protocol's way to send JSON over a program's stdin and stdout.
type Message = {
  readonly id?: number | string;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: { readonly message: string };
};
type Waiting = { readonly resolve: (value: unknown) => void; readonly reject: (error: Error) => void };

const HEAD_END = "\r\n\r\n";

export class JsonRpc {
  #buffer = Buffer.alloc(0);
  #count = 0;
  readonly #waiting = new Map<number | string, Waiting>();
  readonly #write: (text: string) => void;
  /** Answers what the program asks of us. */
  readonly #answer: (method: string, params: unknown) => unknown;

  constructor(write: (text: string) => void, answer: (method: string, params: unknown) => unknown) {
    this.#write = write;
    this.#answer = answer;
  }

  receive(bytes: Uint8Array): void {
    this.#buffer = Buffer.concat([this.#buffer, bytes]);
    for (;;) {
      const headEnd = this.#buffer.indexOf(HEAD_END);
      if (headEnd < 0) return;
      const length = Number(/content-length: *(\d+)/i.exec(this.#buffer.toString("latin1", 0, headEnd))?.[1] ?? 0);
      const start = headEnd + HEAD_END.length;
      if (this.#buffer.length < start + length) return;
      const body = this.#buffer.toString("utf8", start, start + length);
      this.#buffer = this.#buffer.subarray(start + length);
      if (body) this.#take(JSON.parse(body) as Message);
    }
  }

  request(method: string, params: unknown, signal: AbortSignal): Promise<unknown> {
    const id = ++this.#count;
    return new Promise((resolve, reject) => {
      const stop = () => {
        this.#waiting.delete(id);
        reject(signal.reason);
      };
      if (signal.aborted) return stop();
      signal.addEventListener("abort", stop, { once: true });
      const settled =
        <T>(settle: (value: T) => void) =>
        (value: T) => {
          signal.removeEventListener("abort", stop);
          settle(value);
        };
      this.#waiting.set(id, { resolve: settled(resolve), reject: settled(reject) });
      this.#send({ id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    this.#send({ method, params });
  }

  /** The program ended: nothing more will be answered. */
  end(error: Error): void {
    for (const { reject } of this.#waiting.values()) reject(error);
    this.#waiting.clear();
  }

  #take({ id, method, params, result, error }: Message): void {
    if (method !== undefined) {
      if (id !== undefined) this.#send({ id, result: this.#answer(method, params) ?? null });
      return;
    }
    const waiting = id === undefined ? undefined : this.#waiting.get(id);
    if (id === undefined || !waiting) return;
    this.#waiting.delete(id);
    if (error) waiting.reject(new Error(error.message));
    else waiting.resolve(result);
  }

  #send(message: Message): void {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    this.#write(`Content-Length: ${Buffer.byteLength(body)}${HEAD_END}${body}`);
  }
}
