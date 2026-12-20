import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createCabinetMcpServer } from "@praxia/mcp-cabinet/create-server";
import { isLocalhostRequest, validateMcpExternalBearer } from "./external-access.js";

const sessions = new Map<string, StreamableHTTPServerTransport>();

function rejectJson(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

function guardRequest(req: Request, res: Response): boolean {
  if (!isLocalhostRequest(req.socket.remoteAddress)) {
    rejectJson(res, 403, "localhost_only");
    return false;
  }
  if (!process.env.PRAXIA_DB_KEY?.trim()) {
    rejectJson(res, 503, "cabinet_locked");
    return false;
  }
  const configPath = process.env.PRAXIA_MCP_EXTERNAL_ACCESS_FILE;
  if (!validateMcpExternalBearer(configPath, req.headers.authorization)) {
    rejectJson(res, 401, "unauthorized");
    return false;
  }
  return true;
}

export async function handleMcpCabinetPost(req: Request, res: Response): Promise<void> {
  if (!guardRequest(req, res)) return;

  try {
    const sessionId = req.headers["mcp-session-id"];
    const existingId = typeof sessionId === "string" ? sessionId : undefined;

    if (existingId && sessions.has(existingId)) {
      await sessions.get(existingId)!.handleRequest(req, res, req.body);
      return;
    }

    if (existingId && !sessions.has(existingId)) {
      rejectJson(res, 400, "invalid_session");
      return;
    }

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sid) => {
        sessions.set(sid, transport);
      },
    });

    transport.onclose = () => {
      const sid = transport.sessionId;
      if (sid) sessions.delete(sid);
    };

    const server = createCabinetMcpServer({ allowWrite: false, anonymizeEgress: true });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch {
    if (!res.headersSent) rejectJson(res, 500, "internal_error");
  }
}

export async function handleMcpCabinetGet(req: Request, res: Response): Promise<void> {
  if (!guardRequest(req, res)) return;

  const sessionId = req.headers["mcp-session-id"];
  const existingId = typeof sessionId === "string" ? sessionId : undefined;
  if (!existingId || !sessions.has(existingId)) {
    rejectJson(res, 400, "invalid_session");
    return;
  }

  try {
    await sessions.get(existingId)!.handleRequest(req, res);
  } catch {
    if (!res.headersSent) rejectJson(res, 500, "internal_error");
  }
}

/** Vide les sessions (tests). */
export function resetMcpCabinetSessionsForTests(): void {
  sessions.clear();
}
