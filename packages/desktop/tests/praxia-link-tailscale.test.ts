import { describe, it, expect, vi, beforeEach } from "vitest";
import type { execFile } from "node:child_process";

import {
  assertFunnelOff,
  disableServe,
  enableServe,
  getServeStatus,
  getTailscaleStatus,
  parseServeStatus,
  parseTailscaleStatusJson,
} from "../electron/praxia-link/tailscale-serve.js";

type ExecFileCallback = (
  error: NodeJS.ErrnoException | null,
  stdout: string,
  stderr: string,
) => void;

function mockExecFile(
  handler: (file: string, args: string[], callback: ExecFileCallback) => void,
): typeof execFile {
  return vi.fn((file, args, ...rest: unknown[]) => {
    const callback = rest.find((value) => typeof value === "function") as ExecFileCallback;
    handler(file as string, args as string[], callback);
    return undefined as never;
  }) as unknown as typeof execFile;
}

describe("praxia-link tailscale serve", () => {
  let execFileImpl: ReturnType<typeof mockExecFile>;

  beforeEach(() => {
    execFileImpl = mockExecFile(() => {
      throw new Error("execFile mock not configured");
    });
  });

  it("parseTailscaleStatusJson extracts online status and dnsName", () => {
    const status = parseTailscaleStatusJson(
      JSON.stringify({
        BackendState: "Running",
        Self: {
          DNSName: "mac-studio.tail123.ts.net.",
          TailscaleIPs: ["100.64.0.1"],
        },
        CurrentTailnet: {
          Name: "cabinet.example.com",
          MagicDNSSuffix: "tail123.ts.net",
        },
      }),
    );

    expect(status).toEqual({
      installed: true,
      online: true,
      dnsName: "mac-studio.tail123.ts.net",
      tailnetName: "cabinet.example.com",
    });
  });

  it("getTailscaleStatus returns not installed when tailscale binary is missing", async () => {
    execFileImpl = mockExecFile((_file, _args, callback) => {
      callback(Object.assign(new Error("not found"), { code: "ENOENT" }), "", "");
    });

    await expect(getTailscaleStatus({ execFile: execFileImpl })).resolves.toEqual({
      installed: false,
      online: false,
    });
  });

  it("enableServe calls tailscale serve --bg --yes with port", async () => {
    execFileImpl = mockExecFile((file, args, callback) => {
      expect(file).toBe("tailscale");
      expect(args).toEqual(["serve", "--bg", "--yes", "3001"]);
      callback(null, "", "");
    });

    await enableServe(3001, { execFile: execFileImpl });
    expect(execFileImpl).toHaveBeenCalledOnce();
  });

  it("disableServe calls tailscale serve reset", async () => {
    execFileImpl = mockExecFile((file, args, callback) => {
      expect(file).toBe("tailscale");
      expect(args).toEqual(["serve", "reset"]);
      callback(null, "", "");
    });

    await disableServe({ execFile: execFileImpl });
    expect(execFileImpl).toHaveBeenCalledOnce();
  });

  it("getServeStatus parses active serve config and funnel flag", async () => {
    execFileImpl = mockExecFile((file, args, callback) => {
      expect(file).toBe("tailscale");
      expect(args).toEqual(["serve", "status", "--json"]);
      callback(
        null,
        JSON.stringify({
          Web: {
            "mac-studio.tail123.ts.net:443": {
              Handlers: {
                "/": { Proxy: "http://127.0.0.1:3001" },
              },
            },
          },
          AllowFunnel: {},
        }),
        "",
      );
    });

    await expect(getServeStatus({ execFile: execFileImpl })).resolves.toEqual({
      active: true,
      port: 3001,
      funnelEnabled: false,
    });
  });

  it("parseServeStatus detects funnel enabled from AllowFunnel", () => {
    expect(
      parseServeStatus(
        JSON.stringify({
          AllowFunnel: { "host.example.ts.net:443": true },
        }),
      ),
    ).toEqual({
      active: true,
      port: undefined,
      funnelEnabled: true,
    });
  });

  it("assertFunnelOff fails when funnel is enabled", async () => {
    execFileImpl = mockExecFile((_file, _args, callback) => {
      callback(
        null,
        JSON.stringify({
          AllowFunnel: { "host.example.ts.net:443": true },
        }),
        "",
      );
    });

    await expect(assertFunnelOff({ execFile: execFileImpl })).resolves.toEqual({
      ok: false,
      reason: "Tailscale Funnel is enabled; public exposure must be disabled for Praxia Link",
    });
  });

  it("assertFunnelOff passes when funnel is disabled", async () => {
    execFileImpl = mockExecFile((_file, _args, callback) => {
      callback(null, "No serve config", "");
    });

    await expect(assertFunnelOff({ execFile: execFileImpl })).resolves.toEqual({ ok: true });
  });
});
