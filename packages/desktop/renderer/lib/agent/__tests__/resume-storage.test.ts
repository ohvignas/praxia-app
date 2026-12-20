import { describe, it, expect, beforeEach } from "vitest";
import {
  createThreadScopedResumeStorage,
  threadResumeKey,
} from "../resume-storage.js";

// sessionStorage en memoire pour le test (jsdom en fournit un, on le vide).
beforeEach(() => window.sessionStorage.clear());

describe("createThreadScopedResumeStorage", () => {
  it("isole l'id de reprise PAR thread (le vrai fix : B ne lit jamais le flux de A)", () => {
    let tid: string | undefined = "A";
    const s = createThreadScopedResumeStorage("praxia.agent.resume.cabinet", () => tid);
    s.setStreamId("stream-A"); // thread A enregistre son flux
    expect(s.getStreamId()).toBe("stream-A"); // A relit le sien
    tid = "B"; // on bascule sur une nouvelle conversation B
    expect(s.getStreamId()).toBeNull(); // B ne voit PAS le flux de A
    tid = "A";
    expect(s.getStreamId()).toBe("stream-A"); // A le voit toujours
  });

  it("clear() ne vide que la case du thread courant", () => {
    let tid = "A";
    const s = createThreadScopedResumeStorage("base", () => tid);
    s.setStreamId("sA");
    tid = "B";
    s.setStreamId("sB");
    s.clear(); // vide B
    expect(s.getStreamId()).toBeNull();
    tid = "A";
    expect(s.getStreamId()).toBe("sA"); // A intact
  });

  it("sans thread courant : no-op sur (null, aucune ecriture)", () => {
    const s = createThreadScopedResumeStorage("base", () => undefined);
    s.setStreamId("x");
    expect(s.getStreamId()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
  });

  it("set A then get B is null; clear A does not empty B", () => {
    let tid = "A";
    const s = createThreadScopedResumeStorage("praxia.agent.resume.case", () => tid);
    s.setStreamId("stream-A");
    tid = "B";
    expect(s.getStreamId()).toBeNull();
    s.setStreamId("stream-B");
    tid = "A";
    s.clear();
    expect(s.getStreamId()).toBeNull();
    tid = "B";
    expect(s.getStreamId()).toBe("stream-B");
  });

  it("threadResumeKey compose base + threadId", () => {
    expect(threadResumeKey("praxia.agent.resume.cabinet", "T1")).toBe(
      "praxia.agent.resume.cabinet.T1",
    );
  });
});
