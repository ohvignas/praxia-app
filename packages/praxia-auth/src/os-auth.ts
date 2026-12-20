// Stub provider OS auth — implémentation réelle (electron.safeStorage)
// branche dans Plan 31. Ici on expose juste l'interface + un mock testable.
import type { AuthOsProvider } from "./types.js";

/** Provider en mémoire — utile pour les tests et le dev hors Electron. */
export class InMemoryAuthOsProvider implements AuthOsProvider {
  private readonly available: boolean;
  private store = new Map<string, Buffer>();

  constructor(options: { available?: boolean } = {}) {
    this.available = options.available ?? true;
  }

  isAvailable(): Promise<boolean> {
    return Promise.resolve(this.available);
  }

  encrypt(data: Buffer): Promise<Buffer> {
    // Pas un vrai chiffrement — juste un wrap testable. La vraie impl
    // Electron utilise safeStorage qui appelle Keychain / DPAPI.
    const key = `${Date.now()}-${Math.random()}`;
    this.store.set(key, Buffer.from(data));
    return Promise.resolve(Buffer.from(`memstore:${key}`));
  }

  decrypt(blob: Buffer): Promise<Buffer> {
    const s = blob.toString("utf-8");
    if (!s.startsWith("memstore:")) {
      return Promise.reject(new Error("[praxia-auth] invalid blob"));
    }
    const data = this.store.get(s.slice("memstore:".length));
    if (!data) return Promise.reject(new Error("[praxia-auth] blob not found"));
    return Promise.resolve(data);
  }
}

/**
 * Provider Electron — STUB. À remplacer par une implémentation utilisant
 * `electron.safeStorage.encryptString / decryptString` dans Plan 31.
 */
export class ElectronAuthOsProviderStub implements AuthOsProvider {
  isAvailable(): Promise<boolean> {
    return Promise.resolve(false);
  }

  encrypt(_data: Buffer): Promise<Buffer> {
    return Promise.reject(new Error("[praxia-auth] Electron auth not wired — Plan 31"));
  }

  decrypt(_blob: Buffer): Promise<Buffer> {
    return Promise.reject(new Error("[praxia-auth] Electron auth not wired — Plan 31"));
  }
}
