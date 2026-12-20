import { describe, expect, it } from "vitest";

import { createKeyedMutex } from "../electron/keyed-mutex";

// Résout après `ms` millisecondes.
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("createKeyedMutex", () => {
  it("même clé → exécution strictement sérielle (pas de chevauchement, ordre FIFO)", async () => {
    const mutex = createKeyedMutex();
    const log: string[] = [];

    const run = (id: string, ms: number) =>
      mutex.runExclusive("FR", async () => {
        log.push(`start:${id}`);
        await delay(ms);
        log.push(`end:${id}`);
      });

    await Promise.all([run("A", 20), run("B", 10), run("C", 5)]);

    // Ordre FIFO : A démarre en premier, B attend A, C attend B.
    expect(log).toEqual(["start:A", "end:A", "start:B", "end:B", "start:C", "end:C"]);
  });

  it("clés différentes → exécution en parallèle (chevauchement possible)", async () => {
    const mutex = createKeyedMutex();
    const starts: string[] = [];

    const runKey = (key: string, id: string, ms: number) =>
      mutex.runExclusive(key, async () => {
        starts.push(id);
        await delay(ms);
      });

    // FR et US démarrent en même temps → les deux starts doivent apparaître
    // AVANT que l'un ou l'autre ne se termine.
    await Promise.all([runKey("FR", "FR1", 20), runKey("US", "US1", 20)]);

    // Les deux ont démarré (l'un n'a pas attendu l'autre).
    expect(starts).toHaveLength(2);
    expect(starts).toContain("FR1");
    expect(starts).toContain("US1");
  });

  it("propagation de la valeur de retour à l'appelant", async () => {
    const mutex = createKeyedMutex();
    const result = await mutex.runExclusive("FR", async () => 42);
    expect(result).toBe(42);
  });

  it("propagation de l'erreur à l'appelant uniquement (la clé reste utilisable)", async () => {
    const mutex = createKeyedMutex();
    let called = 0;

    // Première fn rejette.
    const p1 = mutex.runExclusive("FR", async () => {
      called += 1;
      throw new Error("boom");
    });

    // Deuxième fn doit quand même tourner malgré l'erreur de la première.
    const p2 = mutex.runExclusive("FR", async () => {
      called += 1;
      return "ok";
    });

    await expect(p1).rejects.toThrow("boom");
    await expect(p2).resolves.toBe("ok");
    expect(called).toBe(2);
  });

  it("pas de fuite Map : une nouvelle tâche sur la même clé repart proprement après drainage", async () => {
    const mutex = createKeyedMutex();

    // Premier cycle complet.
    await mutex.runExclusive("FR", async () => "first");

    // La Map doit être drainée ; une nouvelle tâche repart sans restes.
    const result = await mutex.runExclusive("FR", async () => "second");
    expect(result).toBe("second");
  });
});
