import { statfsSync } from "node:fs";
import { formatBytes } from "./format-units";

export type StatfsFn = (path: string) => { bavail: number; bsize: number };

export type OllamaPullProgress = {
  status: string;
  percent?: number;
  completed?: number;
  total?: number;
};

export type OllamaInstallResult = {
  status: "installed";
  model: string;
};

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export class OllamaModelInstaller {
  private readonly baseUrl: string;
  private readonly fetchFn: FetchFn;
  private readonly statfsFn: StatfsFn;

  constructor(options: { baseUrl?: string; fetch?: FetchFn; statfs?: StatfsFn } = {}) {
    this.baseUrl = (options.baseUrl ?? "http://127.0.0.1:11434").replace(/\/+$/, "");
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
    this.statfsFn = options.statfs ?? ((target) => statfsSync(target));
  }

  async listInstalled(): Promise<string[]> {
    const res = await this.fetchFn(`${this.baseUrl}/api/tags`);
    if (!res.ok) throw new Error(`Ollama tags failed with HTTP ${res.status}`);
    const body = (await res.json()) as { models?: Array<{ name?: unknown; model?: unknown }> };
    return (body.models ?? [])
      .map((model) => (typeof model.name === "string" ? model.name : model.model))
      .filter((name): name is string => typeof name === "string");
  }

  async ensureInstalled(
    model: string,
    options: {
      onProgress?: (event: OllamaPullProgress) => void;
      modelsDir?: string;
      requiredFreeBytes?: number;
    } = {},
  ): Promise<OllamaInstallResult> {
    const installed = await this.listInstalled();
    if (installed.includes(model)) return { status: "installed", model };
    if (options.modelsDir && options.requiredFreeBytes) {
      this.assertEnoughDiskSpace(options.modelsDir, options.requiredFreeBytes, model);
    }

    const res = await this.fetchFn(`${this.baseUrl}/api/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
      body: JSON.stringify({ model, stream: true }),
    });
    if (!res.ok) throw new Error(`Ollama pull failed with HTTP ${res.status}`);

    await readNdjson(res, (line) => {
      const event = JSON.parse(line) as { status?: unknown; completed?: unknown; total?: unknown; error?: unknown };
      if (typeof event.error === "string") throw new Error(event.error);
      const completed = typeof event.completed === "number" ? event.completed : undefined;
      const total = typeof event.total === "number" ? event.total : undefined;
      const progress: OllamaPullProgress = {
        status: typeof event.status === "string" ? event.status : "Téléchargement",
      };
      if (completed !== undefined) progress.completed = completed;
      if (total !== undefined) progress.total = total;
      if (completed !== undefined && total) progress.percent = Math.round((completed / total) * 100);
      options.onProgress?.(progress);
    });

    return { status: "installed", model };
  }

  async remove(model: string): Promise<void> {
    const res = await this.fetchFn(`${this.baseUrl}/api/delete`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ model }),
    });
    if (!res.ok && res.status !== 404) throw new Error(`Ollama delete failed with HTTP ${res.status}`);
  }

  private assertEnoughDiskSpace(modelsDir: string, requiredFreeBytes: number, model: string): void {
    const stats = this.statfsFn(modelsDir);
    const availableBytes = stats.bavail * stats.bsize;
    if (availableBytes >= requiredFreeBytes) return;

    throw new InsufficientDiskSpaceError({
      model,
      modelsDir,
      availableBytes,
      requiredFreeBytes,
    });
  }
}

export class InsufficientDiskSpaceError extends Error {
  readonly model: string;
  readonly modelsDir: string;
  readonly availableBytes: number;
  readonly requiredFreeBytes: number;

  constructor(input: {
    model: string;
    modelsDir: string;
    availableBytes: number;
    requiredFreeBytes: number;
  }) {
    super(
      `Espace disque insuffisant pour installer ${input.model}. Disponible: ${formatBytes(input.availableBytes)}. Requis: ${formatBytes(input.requiredFreeBytes)}. Dossier: ${input.modelsDir}`,
    );
    this.name = "InsufficientDiskSpaceError";
    this.model = input.model;
    this.modelsDir = input.modelsDir;
    this.availableBytes = input.availableBytes;
    this.requiredFreeBytes = input.requiredFreeBytes;
  }
}

async function readNdjson(response: Response, onLine: (line: string) => void): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) {
    for (const line of (await response.text()).split(/\r?\n/)) {
      if (line.trim()) onLine(line.trim());
    }
    return;
  }

  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) onLine(line.trim());
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) onLine(buffer.trim());
}
