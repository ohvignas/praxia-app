import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { ConflictCheckPanel } from "../ConflictCheckPanel";

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ConflictCheckPanel", () => {
  it("n'affiche rien tant qu'aucun nom n'est saisi", () => {
    const spy = vi.spyOn(globalThis, "fetch");
    render(<ConflictCheckPanel clientName={null} opposingParty="" onResult={() => {}} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it("signale une partie adverse trouvée dans une autre affaire et mémorise le résultat", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        json({ data: [{ kind: "partie_adverse", label: "M. Marc DURAND", caseId: "c3", caseReference: "AFF-2026-0003" }] }),
      ),
    );
    const onResult = vi.fn();
    render(<ConflictCheckPanel clientName="Marc Durand" opposingParty="" onResult={onResult} />);
    // Anti-rebond : pas d'appel immédiat.
    expect(spy).not.toHaveBeenCalled();
    const status = await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(status.textContent).toBe("Possible conflit : « M. Marc DURAND » est partie adverse dans AFF-2026-0003.");
    expect(screen.getByRole("status")).toBeTruthy();
    expect(String(spy.mock.calls[0]?.[0])).toContain("/v1/conflicts/check?name=Marc+Durand&role=client");
    await waitFor(() => expect(onResult).toHaveBeenLastCalledWith({
      checkedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
      hits: [{ kind: "partie_adverse", label: "M. Marc DURAND", caseId: "c3", caseReference: "AFF-2026-0003" }],
    }));
  });

  it("panneau démonté pendant le contrôle : la requête en cours est coupée", async () => {
    const signals: AbortSignal[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      if (init?.signal) signals.push(init.signal);
      return new Promise<Response>(() => {});
    });
    const { unmount } = render(<ConflictCheckPanel clientName="Marc Durand" opposingParty="" onResult={() => {}} />);
    await waitFor(() => expect(signals).toHaveLength(1), { timeout: 3000 });
    expect(signals[0]!.aborted).toBe(false);
    unmount();
    expect(signals[0]!.aborted).toBe(true);
  });

  it("transmet le client choisi pour exclure ses propres affaires", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(json({ data: [] })));
    render(<ConflictCheckPanel clientName="Marc Durand" clientId="cli-9" opposingParty="Isabelle Roche" onResult={() => {}} />);
    await screen.findByText("Aucun conflit trouvé dans vos affaires et vos pièces.", undefined, { timeout: 3000 });
    const urls = spy.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("role=client") && u.includes("clientId=cli-9"))).toBe(true);
    expect(urls.some((u) => u.includes("role=adverse") && !u.includes("clientId"))).toBe(true);
  });

  it("l'avocat adverse saisi est contrôlé parmi les clients du cabinet", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(
        String(input).includes("Jean+Roux")
          ? json({ data: [{ kind: "client", label: "Jean ROUX", caseId: null, caseReference: null }] })
          : json({ data: [] }),
      ),
    );
    const onResult = vi.fn();
    render(<ConflictCheckPanel clientName={null} opposingParty="" opposingCounsel="Jean Roux" onResult={onResult} />);
    const line = await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(line.textContent).toBe("Possible conflit : « Jean ROUX » est déjà client du cabinet.");
    const urls = spy.mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual([expect.stringContaining("/v1/conflicts/check?name=Jean+Roux&role=adverse")]);
    await waitFor(() => expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({ hits: [expect.objectContaining({ label: "Jean ROUX" })] })));
  });

  it("aucun conflit : message rassurant, et la date du contrôle est mémorisée", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(json({ data: [] })));
    const onResult = vi.fn();
    render(<ConflictCheckPanel clientName={null} opposingParty="Isabelle Roche" onResult={onResult} />);
    expect(await screen.findByText("Aucun conflit trouvé dans vos affaires et vos pièces.", undefined, { timeout: 3000 })).toBeTruthy();
    await waitFor(() => expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({ hits: [] })));
  });

  it("partie adverse déjà cliente : le message le dit", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(json({ data: [{ kind: "client", label: "Durand, Marc", caseId: null, caseReference: null }] })),
    );
    render(<ConflictCheckPanel clientName={null} opposingParty="Marc Durand" onResult={() => {}} />);
    expect((await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 })).textContent).toBe(
      "Possible conflit : « Durand, Marc » est déjà client du cabinet.",
    );
  });

  it("contrôle en échec : message d'erreur, aucun résultat mémorisé, état « error » signalé", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.reject(new TypeError("réseau")));
    const onResult = vi.fn();
    const onStatusChange = vi.fn();
    render(<ConflictCheckPanel clientName="Marc Durand" opposingParty="" onResult={onResult} onStatusChange={onStatusChange} />);
    expect(await screen.findByText("Le contrôle des conflits n'a pas pu être fait.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(onResult).not.toHaveBeenCalledWith(expect.objectContaining({ checkedAt: expect.any(String) as string }));
    expect(onStatusChange).toHaveBeenNthCalledWith(1, "checking");
    expect(onStatusChange).toHaveBeenLastCalledWith("error");
  });

  it("contrôle en échec : « Réessayer » relance le contrôle", async () => {
    let calls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      calls += 1;
      return calls === 1 ? Promise.reject(new TypeError("réseau")) : Promise.resolve(json({ data: [] }));
    });
    const onStatusChange = vi.fn();
    render(<ConflictCheckPanel clientName="Marc Durand" opposingParty="" onResult={() => {}} onStatusChange={onStatusChange} />);
    fireEvent.click(await screen.findByRole("button", { name: "Réessayer" }, { timeout: 3000 }));
    expect(await screen.findByText("Aucun conflit trouvé dans vos affaires et vos pièces.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(calls).toBe(2);
    expect(onStatusChange).toHaveBeenLastCalledWith("clear");
  });

  it("contrôle qui ne répond pas : passé le délai, il est signalé en échec", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise<Response>(() => undefined));
    const onStatusChange = vi.fn();
    render(<ConflictCheckPanel clientName="Marc Durand" opposingParty="" onResult={() => {}} onStatusChange={onStatusChange} timeoutMs={50} />);
    expect(await screen.findByText("Le contrôle des conflits n'a pas pu être fait.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(onStatusChange).toHaveBeenLastCalledWith("error");
  });

  it("contrôle qui ne répond pas : passé le délai, la requête est coupée", async () => {
    const signals: AbortSignal[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      if (init?.signal) signals.push(init.signal);
      return new Promise<Response>(() => undefined);
    });
    render(<ConflictCheckPanel clientName="Marc Durand" opposingParty="Isabelle Roche" onResult={() => {}} timeoutMs={600} />);
    await waitFor(() => expect(signals).toHaveLength(2), { timeout: 3000 });
    expect(signals.every((s) => !s.aborted)).toBe(true);
    await screen.findByText("Le contrôle des conflits n'a pas pu être fait.", undefined, { timeout: 3000 });
    expect(signals.every((s) => s.aborted)).toBe(true);
  });

  it("saisie modifiée pendant un contrôle : l'ancienne requête est coupée", async () => {
    const signals: AbortSignal[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      if (init?.signal) signals.push(init.signal);
      return new Promise<Response>(() => undefined);
    });
    const { rerender } = render(<ConflictCheckPanel clientName={null} opposingParty="Isabelle" onResult={() => {}} />);
    await waitFor(() => expect(signals).toHaveLength(1), { timeout: 3000 });
    rerender(<ConflictCheckPanel clientName={null} opposingParty="Isabelle Roche" onResult={() => {}} />);
    expect(signals[0]?.aborted).toBe(true);
  });

  it("conflit trouvé après une demande de création : annoncé comme une alerte", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(json({ data: [{ kind: "client", label: "Durand, Marc", caseId: null, caseReference: null }] })),
    );
    render(<ConflictCheckPanel clientName={null} opposingParty="Marc Durand" onResult={() => {}} assertive />);
    const line = await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
  });

  it("conflit trouvé sans demande de création : annonce polie (role status)", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(json({ data: [{ kind: "client", label: "Durand, Marc", caseId: null, caseReference: null }] })),
    );
    render(<ConflictCheckPanel clientName={null} opposingParty="Marc Durand" onResult={() => {}} />);
    const line = await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(line.closest("[role]")?.getAttribute("role")).toBe("status");
  });

  it("signale l'état du contrôle : « conflict » quand un conflit est trouvé", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(json({ data: [{ kind: "client", label: "Durand, Marc", caseId: null, caseReference: null }] })),
    );
    const onStatusChange = vi.fn();
    render(<ConflictCheckPanel clientName={null} opposingParty="Marc Durand" onResult={() => {}} onStatusChange={onStatusChange} />);
    await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(onStatusChange).toHaveBeenLastCalledWith("conflict");
  });
  it("4 correspondances du même client : une seule ligne avec les 4 références", async () => {
    const refs = ["AFF-2026-0002", "AFF-2026-0003", "AFF-2026-0004", "AFF-2026-0005"];
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        json({ data: refs.map((r, i) => ({ kind: "client", label: "Durand, Marc", caseId: `c${i}`, caseReference: r })) }),
      ),
    );
    const onResult = vi.fn();
    render(<ConflictCheckPanel clientName={null} opposingParty="Durand Marc" onResult={onResult} />);
    await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 });
    const lines = screen.getAllByText(/Possible conflit/);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.textContent).toBe(
      "Possible conflit : « Durand, Marc » est déjà client du cabinet (AFF-2026-0002, AFF-2026-0003, AFF-2026-0004, AFF-2026-0005).",
    );
    // Le résultat mémorisé reste complet (non dédoublonné).
    await waitFor(() => expect((onResult.mock.lastCall?.[0] as { hits: unknown[] } | null)?.hits).toHaveLength(4));
  });

  it("partie adverse dans plusieurs affaires : une seule ligne", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        json({
          data: [
            { kind: "partie_adverse", label: "M. DURAND", caseId: "c1", caseReference: "AFF-2026-0001" },
            { kind: "partie_adverse", label: "M. DURAND", caseId: "c2", caseReference: "AFF-2026-0002" },
            { kind: "partie_adverse", label: "M. DURAND", caseId: "c2", caseReference: "AFF-2026-0002" },
          ],
        }),
      ),
    );
    render(<ConflictCheckPanel clientName="Marc Durand" opposingParty="" onResult={() => {}} />);
    await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 });
    const lines = screen.getAllByText(/Possible conflit/);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.textContent).toBe("Possible conflit : « M. DURAND » est partie adverse dans AFF-2026-0001, AFF-2026-0002.");
  });

  it("même pièce dans plusieurs affaires : une seule ligne", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        json({
          data: [
            { kind: "piece", label: "Contrat", caseId: "c1", caseReference: "AFF-2026-0001" },
            { kind: "piece", label: "Contrat", caseId: "c2", caseReference: "AFF-2026-0002" },
          ],
        }),
      ),
    );
    render(<ConflictCheckPanel clientName="Marc Durand" opposingParty="" onResult={() => {}} />);
    await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(screen.getAllByText(/Possible conflit/)).toHaveLength(1);
    expect(screen.getByText(/AFF-2026-0001, AFF-2026-0002/)).toBeTruthy();
  });
  it("4 clients distincts : une ligne par libellé trouvé, pas le nom saisi", async () => {
    const labels = ["Durand, Marc", "Durand, Marc (itération 3)", "Durand, Marc (itération 4)", "Durand, Marc (itération 5)"];
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(json({ data: labels.map((label) => ({ kind: "client", label, caseId: null, caseReference: null })) })),
    );
    render(<ConflictCheckPanel clientName={null} opposingParty="Durand Marc" onResult={() => {}} />);
    await screen.findAllByText(/Possible conflit/, undefined, { timeout: 3000 });
    const lines = screen.getAllByText(/Possible conflit/).map((l) => l.textContent);
    expect(lines).toEqual(labels.map((l) => `Possible conflit : « ${l} » est déjà client du cabinet.`));
  });

  it("21 résultats : l'affaire garde les 20 plus forts, le panneau dit qu'il en reste", async () => {
    const hits = Array.from({ length: 21 }, (_, i) => ({ kind: "piece", label: `Pièce ${i}`, caseId: `c${i}`, caseReference: `AFF-${i}` }));
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(json({ data: hits })));
    const onResult = vi.fn();
    render(<ConflictCheckPanel clientName="Marc Durand" opposingParty="" onResult={onResult} />);
    expect(await screen.findByText("Et 1 autre conflit possible.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.getAllByText(/Possible conflit/)).toHaveLength(20);
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ hits: expect.any(Array) as unknown })));
    const last = onResult.mock.calls.at(-1)![0] as { hits: unknown[] };
    expect(last.hits).toHaveLength(20);
  });

  it("même conflit trouvé par deux champs : enregistré une seule fois sur l'affaire (une place sur 20, pas deux)", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(json({ data: [{ kind: "client", label: "Durand, Marc", caseId: null, caseReference: null, clientId: "cli-1" }] })),
    );
    const onResult = vi.fn();
    render(<ConflictCheckPanel clientName={null} opposingParty="Marc Durand" opposingCounsel="Me Marc Durand" onResult={onResult} />);
    await screen.findAllByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(screen.getAllByText(/Possible conflit/)).toHaveLength(2);
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ hits: expect.any(Array) as unknown })));
    const last = onResult.mock.calls.at(-1)![0] as { hits: unknown[] };
    expect(last.hits).toEqual([{ kind: "client", label: "Durand, Marc", caseId: null, caseReference: null, clientId: "cli-1" }]);
  });

  it("même client trouvé par la partie adverse et par l'avocat adverse : une ligne par champ saisi", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(json({ data: [{ kind: "client", label: "Durand, Marc", caseId: null, caseReference: null, clientId: "cli-1" }] })),
    );
    render(<ConflictCheckPanel clientName={null} opposingParty="Marc Durand" opposingCounsel="Me Marc Durand" onResult={() => {}} />);
    await screen.findAllByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(screen.getAllByText(/Possible conflit/).map((l) => l.textContent)).toEqual([
      "Possible conflit : « Durand, Marc » (partie adverse saisie) est déjà client du cabinet.",
      "Possible conflit : « Durand, Marc » (avocat adverse saisi) est déjà client du cabinet.",
    ]);
  });

  it("deux clients homonymes distincts : deux lignes, jamais fusionnés", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        json({
          data: [
            { kind: "client", label: "Durand, Marc", caseId: null, caseReference: null, clientId: "cli-1" },
            { kind: "client", label: "Durand, Marc", caseId: null, caseReference: null, clientId: "cli-2" },
          ],
        }),
      ),
    );
    render(<ConflictCheckPanel clientName={null} opposingParty="Marc Durand" onResult={() => {}} />);
    await screen.findAllByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(screen.getAllByText(/Possible conflit/)).toHaveLength(2);
  });
});
