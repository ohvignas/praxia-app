import { mkdtempSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  loadSecuritySettings,
  saveAutoLockEnabled,
  saveIdleLockMinutes,
} from "../electron/security-settings";

function freshDir(): string {
  return mkdtempSync(join(tmpdir(), "praxia-sec-"));
}

describe("security-settings", () => {
  it("défaut sans fichier : verrouillage auto désactivé, délai 15 min", () => {
    const dir = freshDir();
    const s = loadSecuritySettings(dir);
    expect(s.autoLockEnabled).toBe(false);
    expect(s.idleLockMinutes).toBe(15);
  });

  it("active puis relit (round-trip) sans toucher au délai", () => {
    const dir = freshDir();
    const saved = saveAutoLockEnabled(dir, true);
    expect(saved.autoLockEnabled).toBe(true);
    const reloaded = loadSecuritySettings(dir);
    expect(reloaded.autoLockEnabled).toBe(true);
    expect(reloaded.idleLockMinutes).toBe(15);
  });

  it("changer le délai préserve l'activation (pas d'effacement croisé)", () => {
    const dir = freshDir();
    saveAutoLockEnabled(dir, true);
    saveIdleLockMinutes(dir, 30);
    const s = loadSecuritySettings(dir);
    expect(s.autoLockEnabled).toBe(true);
    expect(s.idleLockMinutes).toBe(30);
  });

  it("changer l'activation préserve le délai", () => {
    const dir = freshDir();
    saveIdleLockMinutes(dir, 60);
    saveAutoLockEnabled(dir, true);
    const s = loadSecuritySettings(dir);
    expect(s.idleLockMinutes).toBe(60);
    expect(s.autoLockEnabled).toBe(true);
  });

  it("fichier hérité (sans autoLockEnabled) → désactivé par défaut", () => {
    const dir = freshDir();
    writeFileSync(join(dir, "security-settings.json"), JSON.stringify({ version: 1, idleLockMinutes: 15 }), "utf8");
    expect(loadSecuritySettings(dir).autoLockEnabled).toBe(false);
  });

  it("fichier corrompu → défauts (jamais de throw au boot)", () => {
    const dir = freshDir();
    writeFileSync(join(dir, "security-settings.json"), "{pas json", "utf8");
    const s = loadSecuritySettings(dir);
    expect(s.autoLockEnabled).toBe(false);
    expect(s.idleLockMinutes).toBe(15);
  });

  it("délai borné 1..120 et écrit en mode 0600", () => {
    const dir = freshDir();
    expect(saveIdleLockMinutes(dir, 9999).idleLockMinutes).toBe(120);
    expect(saveIdleLockMinutes(dir, 0).idleLockMinutes).toBe(1);
    const raw = readFileSync(join(dir, "security-settings.json"), "utf8");
    expect(JSON.parse(raw)).toMatchObject({ version: 1 });
    const mode = statSync(join(dir, "security-settings.json")).mode & 0o777;
    expect(mode).toBe(0o600);
  });
});
