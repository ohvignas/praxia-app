import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createLinkDeviceAuth } from "../../src/auth/link-device-auth.js";

describe("createLinkDeviceAuth", () => {
  let dir: string;

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("accepts device token when hash matches active file entry", async () => {
    dir = mkdtempSync(join(tmpdir(), "link-auth-"));
    const deviceToken = "device-token-with-sufficient-entropy-for-validation";
    const tokenHash = createHash("sha256").update(deviceToken).digest("hex");
    const filePath = join(dir, "paired-devices.json");
    writeFileSync(filePath, JSON.stringify([{ tokenHash, status: "active" }]));

    const auth = createLinkDeviceAuth({ PRAXIA_LINK_PAIRED_DEVICES_FILE: filePath });
    expect(auth).not.toBeNull();

    await expect(auth!.verifyBearer(deviceToken)).resolves.toEqual({
      userId: 42,
      cabinetId: "cab-1",
      isAdmin: true,
      source: "link",
    });
  });
});
