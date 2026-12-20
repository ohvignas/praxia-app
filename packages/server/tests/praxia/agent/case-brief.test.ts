import { describe, it, expect } from "vitest";
import {
  formatCaseBrief,
  noOpenCaseBrief,
  notFoundBrief,
} from "../../../src/api/v1/praxia/agent/case-brief";

describe("case-brief", () => {
  it("no_open_case : empty + message FR, pas d'id", () => {
    const r = noOpenCaseBrief();
    expect(r.empty).toBe(true);
    expect(r.reason).toBe("no_open_case");
    expect(r.message).toMatch(/aucune affaire/i);
  });

  it("not_found : empty, pas de fuite", () => {
    const r = notFoundBrief();
    expect(r.empty).toBe(true);
    expect(r.reason).toBe("not_found");
    expect(JSON.stringify(r)).not.toMatch(/seed-case/);
  });

  it("formate une fiche courte sans id technique ni texte de pièce", () => {
    const r = formatCaseBrief({
      reference: "AFF-2026-0001",
      matter: "Licenciement",
      stageLabel: "Instruction",
      client: {
        name: "Dupont",
        kind: "person",
        contact: null,
        phone: "0600000000",
        email: "d@x.fr",
        city: "Lyon",
        notes: "RAS",
      },
      pieceNames: ["Contrat.pdf", "Lettre.pdf"],
      openTasks: ["Relancer l'expert"],
      upcomingDeadlines: [{ label: "Audience", dueDate: "2026-09-01" }],
      mailSubjects: ["PV audit"],
    });
    expect(r.empty).toBe(false);
    expect(r.emptyPieces).toBe(false);
    expect(r.unknownClient).toBe(false);
    expect(r.text).toContain("AFF-2026-0001");
    expect(r.text).toContain("Dupont");
    expect(r.text).toMatch(/personne/);
    expect(r.text).toContain("Instruction");
    expect(r.text).toContain("Contrat.pdf");
    expect(r.text).toContain("Audience (1er septembre 2026)");
    expect(r.text).not.toContain("2026-09-01");
    expect(r.text).not.toContain("seed-case");
    expect(r.text).not.toMatch(/article 7 du contrat/i);
  });

  it("marque emptyPieces et unknownClient", () => {
    const r = formatCaseBrief({
      reference: "AFF-2026-0002",
      matter: "X",
      stageLabel: "Ouverture",
      client: null,
      pieceNames: [],
      openTasks: [],
      upcomingDeadlines: [],
      mailSubjects: [],
    });
    expect(r.emptyPieces).toBe(true);
    expect(r.unknownClient).toBe(true);
    expect(r.text).toMatch(/0 pièce/i);
    expect(r.text).toMatch(/client inconnu/i);
  });
});

describe("case-brief — représentation", () => {
  const base = {
    reference: "AFF-1",
    matter: "Licenciement",
    stageLabel: "Instruction",
    client: { name: "Durand, Marc", kind: "person", contact: null, phone: null, email: null, city: null, notes: null },
    pieceNames: [],
    openTasks: [],
    upcomingDeadlines: [],
    mailSubjects: [],
  };
  it("ajoute partie représentée, partie adverse et juridiction", () => {
    const r = formatCaseBrief({
      ...base,
      clientRole: "demandeur",
      opposingParty: "Ateliers Rhône-Mécanique SAS",
      court: "Conseil de prud'hommes de Lyon",
    });
    expect(r.text).toContain(
      "Partie représentée : Durand, Marc (partie demanderesse) · Partie adverse : Ateliers Rhône-Mécanique SAS · Juridiction : Conseil de prud'hommes de Lyon",
    );
  });
  it("fiche client inconnue : le nom de l'affaire sert de repli", () => {
    const r = formatCaseBrief({ ...base, client: null, clientName: "Durand, Marc", clientRole: "defendeur" });
    expect(r.text).toContain("Partie représentée : Durand, Marc (partie défenderesse)");
  });
  it("rôle inconnu : pas de ligne de représentation", () => {
    expect(formatCaseBrief(base).text).not.toContain("Partie représentée");
  });
  it("lot 4 F-1 : aucune échéance saisie → la fiche renvoie aux pièces au lieu d'affirmer l'absence", () => {
    const r = formatCaseBrief({ ...base, pieceNames: ["convocation.txt"], upcomingDeadlines: [] });
    expect(r.text).toContain("Échéances saisies dans la fiche : 0");
    expect(r.text).toMatch(/peut figurer dans les pièces/);
  });

  describe("notes d'entretien", () => {
    const base = {
      reference: "AFF-2026-0001",
      matter: "Licenciement",
      stageLabel: "Instruction",
      client: null,
      pieceNames: [],
      openTasks: [],
      upcomingDeadlines: [],
      mailSubjects: [],
    };

    it("inclut la section avec le titre, la date et le début du corps", () => {
      const r = formatCaseBrief({
        ...base,
        notes: [{ title: "RDV du 3 novembre", metAt: "2026-11-03", body: "Le client a été convoqué le 2 octobre." }],
      });
      expect(r.text).toContain("Notes d'entretien (1)");
      expect(r.text).toContain("RDV du 3 novembre");
      expect(r.text).toContain("3 novembre 2026");
      expect(r.text).toContain("Le client a été convoqué le 2 octobre.");
    });

    it("tronque chaque corps à 1 500 caractères, garde 5 notes au plus", () => {
      const notes = Array.from({ length: 7 }, (_, i) => ({
        title: `Note ${i + 1}`,
        metAt: null,
        body: i === 0 ? "a".repeat(1500) + "ZZZ" : "court",
      }));
      const r = formatCaseBrief({ ...base, notes });
      expect(r.text).toContain("a".repeat(1500));
      expect(r.text).not.toContain("ZZZ");
      expect(r.text).toContain("Note 5");
      expect(r.text).not.toContain("Note 6");
      expect(r.text).toContain("Notes d'entretien (7)");
    });

    it("sans note : aucune section", () => {
      expect(formatCaseBrief({ ...base, notes: [] }).text).not.toContain("Notes d'entretien");
      expect(formatCaseBrief(base).text).not.toContain("Notes d'entretien");
    });
  });
});
