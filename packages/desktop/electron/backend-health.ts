import * as http from "node:http";

// Sonde de santé qui vérifie qu'on parle à NOTRE backend et pas à un autre
// serveur qui occuperait le même port (ex. un serveur de dev sur 3001) :
// `/health` est public, donc un 200 seul ne prouve rien. On rejoue ensuite une
// route authentifiée avec le jeton de session généré par ce process : seul
// notre backend (lancé avec PRAXIA_BRIDGE_TOKEN = ce jeton) l'accepte.

export type BackendProbe = "ours" | "foreign" | "down";

const AUTH_PROBE_PATH = "/v1/settings/web-search";

export async function probeOwnBackend(input: {
  port: number;
  token: string;
  timeoutMs?: number;
}): Promise<BackendProbe> {
  const timeoutMs = input.timeoutMs ?? 1000;
  const health = await getStatus(input.port, "/health", timeoutMs);
  if (health !== 200) return "down";
  const auth = await getStatus(input.port, AUTH_PROBE_PATH, timeoutMs, {
    Authorization: `Bearer ${input.token}`,
  });
  // 401/403 : jeton refusé (autre instance Praxia) ; 404 : autre application.
  if (auth === 401 || auth === 403 || auth === 404) return "foreign";
  if (auth !== null && auth >= 200 && auth < 300) return "ours";
  return "down";
}

function getStatus(
  port: number,
  path: string,
  timeoutMs: number,
  headers: Record<string, string> = {},
): Promise<number | null> {
  return new Promise((resolve) => {
    const req = http.request(
      { hostname: "127.0.0.1", port, path, method: "GET", timeout: timeoutMs, headers },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? null);
      },
    );
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.end();
  });
}
