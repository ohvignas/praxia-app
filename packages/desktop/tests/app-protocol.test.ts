import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  APP_HOST,
  APP_INDEX_URL,
  APP_SCHEME,
  registerAppProtocolHandler,
  registerAppSchemeAsPrivileged,
  resolveAppProtocolFilePath,
} from "../electron/app-protocol";

const BUNDLE = path.resolve("/tmp/praxia-bundle/dist");

describe("resolveAppProtocolFilePath", () => {
  it("maps app://praxia/index.html to the bundle index", () => {
    expect(resolveAppProtocolFilePath(APP_INDEX_URL, BUNDLE)).toBe(path.join(BUNDLE, "index.html"));
  });

  it("maps the host root to index.html", () => {
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/`, BUNDLE)).toBe(path.join(BUNDLE, "index.html"));
  });

  it("maps allowlisted assets under the bundle root", () => {
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/assets/index.js`, BUNDLE)).toBe(
      path.join(BUNDLE, "assets", "index.js"),
    );
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/assets/index.css`, BUNDLE)).toBe(
      path.join(BUNDLE, "assets", "index.css"),
    );
  });

  it("refuses path traversal with ..", () => {
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/../electron/main.js`, BUNDLE)).toBeNull();
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/foo/../../electron/main.js`, BUNDLE)).toBeNull();
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/assets/../../../etc/passwd`, BUNDLE)).toBeNull();
  });

  it("refuses encoded .. traversal", () => {
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/%2e%2e/electron/main.js`, BUNDLE)).toBeNull();
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/assets/%2e%2e/%2e%2e/electron/main.js`, BUNDLE)).toBeNull();
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/%2E%2E/secret.html`, BUNDLE)).toBeNull();
  });

  it("refuses a different host or scheme", () => {
    expect(resolveAppProtocolFilePath("app://evil/index.html", BUNDLE)).toBeNull();
    expect(resolveAppProtocolFilePath("file:///tmp/praxia-bundle/dist/index.html", BUNDLE)).toBeNull();
    expect(resolveAppProtocolFilePath("https://praxia/index.html", BUNDLE)).toBeNull();
  });

  it("refuses extensions outside the allowlist", () => {
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/payload.exe`, BUNDLE)).toBeNull();
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/main.ts`, BUNDLE)).toBeNull();
  });

  it("refuses Windows drive / backslash paths", () => {
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/C:/Windows/notepad.exe`, BUNDLE)).toBeNull();
    expect(resolveAppProtocolFilePath(`app://${APP_HOST}/foo\\..\\secret.html`, BUNDLE)).toBeNull();
  });
});

describe("registerAppProtocolHandler", () => {
  it("serves allowlisted files and 404s traversal", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "praxia-app-protocol-"));
    try {
      fs.writeFileSync(path.join(tmp, "index.html"), "<html></html>");
      const handlers = new Map<string, (request: Request) => Response | Promise<Response>>();
      registerAppProtocolHandler(
        {
          handle(scheme, handler) {
            handlers.set(scheme, handler);
          },
        },
        tmp,
        () => "default-src 'self'",
      );
      const handle = handlers.get(APP_SCHEME);
      expect(handle).toBeTypeOf("function");
      const ok = await handle!(new Request(APP_INDEX_URL));
      expect(ok.status).toBe(200);
      // Bypass Request URL normalization so the raw `..` is what the handler sees.
      const denied = await handle!({ url: `app://${APP_HOST}/../secret.html` } as Request);
      expect(denied.status).toBe(404);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("registerAppProtocolHandler — Response", () => {
  function setup(files: Record<string, string>, getCsp: () => string = () => "default-src 'self'") {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "praxia-app-protocol-"));
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(tmp, name), content);
    }
    let handle!: (request: Request) => Response | Promise<Response>;
    registerAppProtocolHandler({ handle: (_s, h) => void (handle = h) }, tmp, getCsp);
    return { tmp, handle };
  }

  it("la Response de app:// porte l'en-tête Content-Security-Policy", async () => {
    const { tmp, handle } = setup({ "index.html": "<html></html>" }, () => "default-src 'self'; x");
    try {
      const res = await handle(new Request(APP_INDEX_URL));
      expect(res.headers.get("content-security-policy")).toBe("default-src 'self'; x");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("lit le fichier via fs.promises.readFile (pas net.fetch file://)", async () => {
    const { tmp, handle } = setup({ "index.html": "<html>ok</html>" });
    const spy = vi.spyOn(fs.promises, "readFile");
    try {
      const res = await handle(new Request(APP_INDEX_URL));
      expect(await res.text()).toBe("<html>ok</html>");
      expect(spy).toHaveBeenCalledWith(path.join(tmp, "index.html"));
    } finally {
      spy.mockRestore();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("sert .gif .avif .webmanifest avec le bon MIME", async () => {
    const { tmp, handle } = setup({ "a.gif": "g", "a.avif": "v", "a.webmanifest": "{}", "a.js": "1", "a.wasm": "w" });
    try {
      const mime = async (f: string) => (await handle(new Request(`app://${APP_HOST}/${f}`))).headers.get("content-type");
      expect(await mime("a.gif")).toBe("image/gif");
      expect(await mime("a.avif")).toBe("image/avif");
      expect(await mime("a.webmanifest")).toBe("application/manifest+json");
      expect(await mime("a.js")).toMatch(/javascript/);
      expect(await mime("a.wasm")).toBe("application/wasm");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("sert les fichiers du modèle Whisper (.onnx, .txt) avec le bon MIME", async () => {
    const dir = "models/onnx-community/whisper-base";
    const { tmp, handle } = setup({});
    try {
      fs.mkdirSync(path.join(tmp, dir, "onnx"), { recursive: true });
      fs.writeFileSync(path.join(tmp, dir, "onnx/encoder_model_q4.onnx"), "x");
      fs.writeFileSync(path.join(tmp, dir, "merges.txt"), "a b");
      fs.writeFileSync(path.join(tmp, dir, "tokenizer.json"), "{}");
      const get = (f: string) => handle(new Request(`app://${APP_HOST}/${dir}/${f}`));
      const onnx = await get("onnx/encoder_model_q4.onnx");
      expect(onnx.status).toBe(200);
      expect(onnx.headers.get("content-type")).toBe("application/octet-stream");
      const txt = await get("merges.txt");
      expect(txt.status).toBe(200);
      expect(txt.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect((await get("tokenizer.json")).status).toBe(200);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("renvoie 404 si la lecture échoue", async () => {
    const { tmp, handle } = setup({});
    try {
      expect((await handle(new Request(APP_INDEX_URL))).status).toBe(404);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("registerAppSchemeAsPrivileged", () => {
  it("registers app as a standard secure scheme before ready", () => {
    const registerSchemesAsPrivileged = vi.fn();
    registerAppSchemeAsPrivileged({ registerSchemesAsPrivileged });
    expect(registerSchemesAsPrivileged).toHaveBeenCalledWith([
      {
        scheme: APP_SCHEME,
        privileges: {
          standard: true,
          secure: true,
          supportFetchAPI: true,
          corsEnabled: true,
        },
      },
    ]);
  });
});
