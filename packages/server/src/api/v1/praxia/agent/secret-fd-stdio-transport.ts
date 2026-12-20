import { spawn, type ChildProcess } from "node:child_process";
import type { Writable } from "node:stream";
import { ReadBuffer, serializeMessage } from "@modelcontextprotocol/sdk/shared/stdio.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";

export interface SecretFdStdioParams {
  command: string;
  args: string[];
  /** Environnement complet du processus (déjà filtré par l'appelant). Aucun secret ici. */
  env: Record<string, string>;
  /** Remis au processus par le descripteur 3, en une ligne JSON, puis le descripteur est fermé. */
  secrets: Record<string, string>;
}

/**
 * Transport MCP stdio dont les secrets passent par un descripteur hérité (fd 3), pas par l'environnement de lancement,
 * lisible par `ps eww` (#520). Le processus reçoit `PRAXIA_SECRETS_FD=3` et lit ce descripteur au démarrage
 * (`@praxia/mcp-cabinet`, `boot-secret.ts`). Le reste suit `StdioClientTransport` du SDK : une ligne JSON-RPC par message.
 */
export class SecretFdStdioTransport implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;

  private process: ChildProcess | undefined;
  private readonly readBuffer = new ReadBuffer();

  constructor(private readonly params: SecretFdStdioParams) {}

  start(): Promise<void> {
    if (this.process) throw new Error("SecretFdStdioTransport déjà démarré.");
    return new Promise((resolve, reject) => {
      const child = spawn(this.params.command, this.params.args, {
        env: { ...this.params.env, PRAXIA_SECRETS_FD: "3" },
        stdio: ["pipe", "pipe", "inherit", "pipe"],
        shell: false,
      });
      this.process = child;
      child.on("error", (error) => {
        reject(error);
        this.onerror?.(error);
      });
      child.on("spawn", () => resolve());
      child.on("close", () => {
        this.process = undefined;
        this.onclose?.();
      });
      child.stdin?.on("error", (error) => this.onerror?.(error));
      child.stdout?.on("data", (chunk: Buffer) => {
        try {
          this.readBuffer.append(chunk);
          this.processReadBuffer();
        } catch (error) {
          this.onerror?.(error as Error);
          this.close().catch(() => {});
        }
      });
      child.stdout?.on("error", (error) => this.onerror?.(error));
      const secretsFd = child.stdio[3] as Writable;
      secretsFd.on("error", (error) => this.onerror?.(error));
      secretsFd.end(JSON.stringify(this.params.secrets) + "\n");
    });
  }

  private processReadBuffer(): void {
    for (;;) {
      try {
        const message = this.readBuffer.readMessage();
        if (message === null) break;
        this.onmessage?.(message);
      } catch (error) {
        this.onerror?.(error as Error);
      }
    }
  }

  async close(): Promise<void> {
    const child = this.process;
    this.process = undefined;
    if (child) {
      const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
      const wait = (): Promise<void> => Promise.race([closed, new Promise<void>((r) => setTimeout(r, 2000).unref())]);
      try {
        child.stdin?.end();
      } catch {
        // déjà fermé
      }
      await wait();
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGTERM");
        await wait();
      }
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
    this.readBuffer.clear();
  }

  send(message: JSONRPCMessage): Promise<void> {
    return new Promise((resolve, reject) => {
      const stdin = this.process?.stdin;
      if (!stdin) {
        reject(new Error("Not connected"));
        return;
      }
      if (stdin.write(serializeMessage(message))) resolve();
      else stdin.once("drain", resolve);
    });
  }
}
