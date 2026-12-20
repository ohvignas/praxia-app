export interface VaultManifest {
  chunkCount: number;
  totalBytes: number;
  updatedAt: string | null;
}
export interface VaultHttpClient {
  putChunk(index: number, blob_b64: string): Promise<void>;
  getManifest(): Promise<VaultManifest>;
  getChunk(index: number): Promise<{ blob_b64: string }>;
  deleteVault(): Promise<void>;
}

/** Découpe un buffer en morceaux de `chunkSize` octets (le dernier peut être plus petit). */
export function chunkBuffer(buf: Buffer, chunkSize: number): Buffer[] {
  if (chunkSize <= 0) throw new Error("chunkSize must be > 0");
  const out: Buffer[] = [];
  for (let off = 0; off < buf.length; off += chunkSize) {
    out.push(buf.subarray(off, Math.min(off + chunkSize, buf.length)));
  }
  return out.length > 0 ? out : [Buffer.alloc(0)];
}

/** Chiffré-opaque : upload les octets (déjà chiffrés) en chunks base64. Remplace tout backup précédent. */
export async function backupBytes(bytes: Buffer, client: VaultHttpClient, chunkSize: number): Promise<{ chunkCount: number }> {
  await client.deleteVault(); // évite des chunks orphelins d'un backup plus grand
  const chunks = chunkBuffer(bytes, chunkSize);
  for (const [i, chunk] of chunks.entries()) {
    await client.putChunk(i, chunk.toString("base64"));
  }
  return { chunkCount: chunks.length };
}

/** Télécharge tous les chunks (0..chunkCount-1) et reconstitue le buffer original. */
export async function restoreBytes(client: VaultHttpClient): Promise<Buffer> {
  const { chunkCount } = await client.getManifest();
  const parts: Buffer[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const { blob_b64 } = await client.getChunk(i);
    parts.push(Buffer.from(blob_b64, "base64"));
  }
  return Buffer.concat(parts);
}

/** Client HTTP vers le portail. Bearer = clé de licence. Jamais la clé loggée. */
export function createVaultHttpClient(opts: {
  portalUrl: string;
  licenseKey: string;
  fetchImpl?: typeof fetch;
}): VaultHttpClient {
  const doFetch = opts.fetchImpl ?? fetch;
  const base = opts.portalUrl.replace(/\/$/, "");
  const headers = { Authorization: `Bearer ${opts.licenseKey}`, "Content-Type": "application/json", Accept: "application/json" };
  async function ok(res: Response): Promise<Response> {
    if (!res.ok) throw new Error(`vault request failed: HTTP ${res.status}`);
    return res;
  }
  return {
    async putChunk(index, blob_b64) {
      await ok(await doFetch(`${base}/api/vault/blobs/${index}`, { method: "PUT", headers, body: JSON.stringify({ blob_b64 }) }));
    },
    async getManifest() {
      const res = await ok(await doFetch(`${base}/api/vault/manifest`, { method: "GET", headers }));
      return (await res.json()) as VaultManifest;
    },
    async getChunk(index) {
      const res = await ok(await doFetch(`${base}/api/vault/blobs/${index}`, { method: "GET", headers }));
      return (await res.json()) as { blob_b64: string };
    },
    async deleteVault() {
      await ok(await doFetch(`${base}/api/vault`, { method: "DELETE", headers }));
    },
  };
}
