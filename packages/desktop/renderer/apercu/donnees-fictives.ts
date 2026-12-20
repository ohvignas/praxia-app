// Données FICTIVES du mode aperçu : noms, affaires et dates inventés, aucun vrai client. En mémoire seulement.
// Les formes suivent les DTO de `renderer/lib/api/*` (typées contre eux : un champ renommé casse la compilation).

import type { CaseDto, CaseDocumentDto, CaseIngestionStatus } from "../lib/api/cases";
import type { ClientDto } from "../lib/api/clients";
import type { AgendaDeadline } from "../lib/api/caseDeadlines";
import type { TaskSummary } from "../lib/api/caseTasks";
import type { CaseNote } from "../lib/api/caseNotes";
import type { ProfileDto } from "../lib/api/profile";
import type { CabinetDto } from "../lib/api/cabinet";
import type { NotificationItem } from "../lib/api/notifications";
import type { MemberDto } from "../lib/api/members";
import type { DocumentTemplate } from "../lib/api/templates";
import type { LegalLibraryStatusDto, LegalLibraryStatsDto, LegalLibraryTocEntryDto } from "../lib/api/legal-library";
import type { AiModelSettingsView } from "../lib/api/ai-model-settings";

const CABINET_ID = "cab-apercu";

/** Date ISO à `jours` jours d'aujourd'hui (négatif : passé) — l'agenda reste vivant quel que soit le jour. */
export function dansJours(jours: number): string {
  const d = new Date();
  d.setHours(9, 30, 0, 0);
  d.setDate(d.getDate() + jours);
  return d.toISOString();
}
const jourSeul = (jours: number) => dansJours(jours).slice(0, 10);

export interface DonneesApercu {
  clients: ClientDto[];
  affaires: CaseDto[];
  documents: Record<string, CaseDocumentDto[]>;
  echeances: AgendaDeadline[];
  taches: TaskSummary[];
  notes: CaseNote[];
  profil: ProfileDto;
  cabinet: CabinetDto;
  notifications: NotificationItem[];
  membres: MemberDto[];
  modeles: AiModelSettingsView;
  gabarits: DocumentTemplate[];
}

function client(id: string, name: string, kind: ClientDto["kind"], city: string, joursCreation: number): ClientDto {
  return {
    id,
    cabinet_id: CABINET_ID,
    name,
    kind,
    contact: kind === "company" ? "Service juridique" : null,
    phone: "01 23 45 67 89",
    emails: [`contact@${id}.exemple.invalid`],
    address_line: "12 rue de l'Exemple",
    postal_code: "75000",
    city,
    siret: kind === "company" ? "000 000 000 00000" : null,
    notes: "Client fictif (aperçu).",
    kyc_id_type: null,
    kyc_id_reference: null,
    kyc_verified_at: null,
    kyc_verified_by: null,
    kyc_beneficial_owner: null,
    kyc_risk: "normal",
    kyc_notes: null,
    created_at: dansJours(joursCreation),
  };
}

function affaire(p: Partial<CaseDto> & Pick<CaseDto, "id" | "reference" | "client_name" | "matter">): CaseDto {
  return {
    sensitivity: "medium",
    jurisdiction_id: "FR",
    created_at: dansJours(-30),
    pieces_count: 0,
    workflow_status: "active",
    ...p,
  };
}

function piece(caseId: string, n: number, name: string, status: CaseDocumentDto["status"] = "indexed"): CaseDocumentDto {
  return {
    id: `${caseId}-doc-${n}`,
    case_id: caseId,
    name,
    size_bytes: 180_000 + n * 23_000,
    sha256: `apercu${caseId}${n}`.padEnd(64, "0"),
    status,
    created_at: dansJours(-20 + n),
    source_root_name: "Pièces (aperçu)",
    source_relative_path: name,
    normalized_path: null,
    normalization_engine: null,
    metadata_path: null,
    error: null,
    indexed_at: status === "indexed" ? dansJours(-19 + n) : null,
    chunk_count: status === "indexed" ? 12 + n : null,
    piece_number: n,
    piece_label: name.replace(/\.pdf$/, ""),
  };
}

export function creerDonnees(): DonneesApercu {
  const clients = [
    client("cli-arnaud", "Arnaud Fictif", "person", "Lyon", -120),
    client("cli-boulangerie", "Boulangerie des Exemples SARL", "company", "Nantes", -90),
    client("cli-durand", "Claire Imaginaire", "person", "Bordeaux", -45),
  ];
  const affaires: CaseDto[] = [
    affaire({
      id: "aff-001",
      reference: "APERCU-001",
      client_id: "cli-arnaud",
      client_name: "Arnaud Fictif",
      matter: "Licenciement contesté",
      client_role: "demandeur",
      opposing_party: "Société Modèle SAS",
      court: "Conseil de prud'hommes de Lyon",
      opposing_counsel: "Me Exemple Adverse",
      workflow_status: "hearing",
      created_at: dansJours(-60),
      pieces_count: 3,
    }),
    affaire({
      id: "aff-002",
      reference: "APERCU-002",
      client_id: "cli-boulangerie",
      client_name: "Boulangerie des Exemples SARL",
      matter: "Bail commercial : révision du loyer",
      client_role: "defendeur",
      opposing_party: "SCI Imaginaire",
      court: "Tribunal judiciaire de Nantes",
      workflow_status: "active",
      created_at: dansJours(-25),
      pieces_count: 2,
    }),
    affaire({
      id: "aff-003",
      reference: "APERCU-003",
      client_id: "cli-durand",
      client_name: "Claire Imaginaire",
      matter: "Succession : partage amiable",
      client_role: "autre",
      workflow_status: "waiting",
      created_at: dansJours(-10),
      pieces_count: 1,
    }),
    affaire({
      id: "aff-004",
      reference: "APERCU-004",
      client_id: "cli-arnaud",
      client_name: "Arnaud Fictif",
      matter: "Recouvrement de créance (close)",
      workflow_status: "closed",
      closed_at: dansJours(-5),
      closure_reason: "Accord transactionnel (fictif)",
      created_at: dansJours(-200),
      pieces_count: 0,
    }),
  ];
  const documents: Record<string, CaseDocumentDto[]> = {
    "aff-001": [
      piece("aff-001", 1, "Contrat de travail.pdf"),
      piece("aff-001", 2, "Lettre de licenciement.pdf"),
      piece("aff-001", 3, "Bulletins de salaire.pdf", "indexing"),
    ],
    "aff-002": [piece("aff-002", 1, "Bail commercial.pdf"), piece("aff-002", 2, "Commandement de payer.pdf")],
    "aff-003": [piece("aff-003", 1, "Acte de notoriété.pdf")],
  };
  const echeance = (
    id: string,
    caseId: string,
    label: string,
    jours: number,
    kind: AgendaDeadline["kind"],
  ): AgendaDeadline => {
    const a = affaires.find((c) => c.id === caseId)!;
    return {
      id,
      cabinet_id: CABINET_ID,
      case_id: caseId,
      label,
      due_date: jourSeul(jours),
      created_at: dansJours(-15),
      kind,
      source_document_id: null,
      source_excerpt: null,
      done_at: null,
      case_reference: a.reference,
      client_name: a.client_name,
      case_closed_at: a.closed_at ?? null,
    };
  };
  const echeances = [
    echeance("ech-1", "aff-001", "Audience de jugement", 3, "audience"),
    echeance("ech-2", "aff-002", "Conclusions en réponse", 9, "echeance"),
    echeance("ech-3", "aff-003", "Rendez-vous avec le notaire", 1, "rdv"),
    echeance("ech-4", "aff-002", "Bordereau de pièces", -2, "echeance"),
  ];
  const taches: TaskSummary[] = [
    { id: "tac-1", cabinet_id: CABINET_ID, case_id: "aff-001", title: "Relire les bulletins de salaire", done: false, created_at: dansJours(-4) },
    { id: "tac-2", cabinet_id: CABINET_ID, case_id: "aff-001", title: "Préparer le bordereau", done: true, created_at: dansJours(-8) },
    { id: "tac-3", cabinet_id: CABINET_ID, case_id: "aff-002", title: "Appeler le client", done: false, created_at: dansJours(-1) },
  ];
  const notes: CaseNote[] = [
    {
      id: "note-1",
      case_id: "aff-001",
      title: "Premier rendez-vous",
      body: "Notes fictives du mode aperçu : chronologie des faits, points à vérifier.",
      met_at: dansJours(-55),
      created_at: dansJours(-55),
      updated_at: dansJours(-50),
    },
  ];
  return {
    clients,
    affaires,
    documents,
    echeances,
    taches,
    notes,
    profil: {
      display_name: "Me Camille Exemple",
      barreau: "Barreau fictif",
      toque: "X000",
      specialties: ["Droit du travail", "Baux commerciaux"],
      phone: "01 23 45 67 89",
      email: "camille.exemple@cabinet-exemple.invalid",
      updated_at: dansJours(-3),
    },
    cabinet: { id: CABINET_ID, name: "Cabinet Exemple (aperçu)", jurisdiction_id: "FR", created_at: dansJours(-365) },
    notifications: [
      {
        id: "notif-1",
        type: "deadline",
        severity: "warning",
        title: "Audience dans 3 jours",
        body: "APERCU-001 : audience de jugement (fictive).",
        action_url: "#/cases/aff-001",
        read_at: null,
        created_at: dansJours(-1),
      },
      {
        id: "notif-2",
        type: "info",
        severity: "info",
        title: "Bibliothèque à jour",
        body: "Notification fictive du mode aperçu.",
        action_url: null,
        read_at: dansJours(-2),
        created_at: dansJours(-3),
      },
    ],
    membres: [
      { id: "mem-1", cabinet_id: CABINET_ID, name: "Me Camille Exemple", email: "camille.exemple@cabinet-exemple.invalid", role: "admin", seat_status: "active", created_at: dansJours(-365) },
      { id: "mem-2", cabinet_id: CABINET_ID, name: "Dominique Modèle", email: "dominique.modele@cabinet-exemple.invalid", role: "assistant", seat_status: "invited", created_at: dansJours(-7) },
    ],
    modeles: {
      mode: "local",
      modelId: "local",
      models: [{ id: "apercu/modele-en-ligne", label: "Modèle en ligne (aperçu)" }],
      hasKey: false,
      keyHint: null,
      consentAt: null,
      effective: "local",
    },
    gabarits: [
      {
        id: "tpl-1",
        name: "Lettre de mise en demeure",
        kind: "courrier",
        body: "Madame, Monsieur, … (gabarit fictif)",
        is_builtin: true,
        created_at: dansJours(-100),
        updated_at: dansJours(-100),
      },
    ],
  };
}

export function statutIngestion(docs: readonly CaseDocumentDto[]): CaseIngestionStatus {
  const compte = (s: CaseDocumentDto["status"]) => docs.filter((d) => d.status === s).length;
  return {
    total: docs.length,
    queued: compte("queued"),
    converting: compte("converting"),
    chunking: compte("chunking"),
    indexing: compte("indexing"),
    indexed: compte("indexed"),
    failed: compte("failed"),
    cancelled: compte("cancelled"),
  };
}

export const STATUT_BIBLIOTHEQUE: LegalLibraryStatusDto = { packs: [], online: ["FR"] };

export const STATS_BIBLIOTHEQUE: LegalLibraryStatsDto = {
  pack_version: "2026.11.20-apercu",
  computed_at: "2026-11-20T04:00:00.000Z",
  total_documents: 1_284_517,
  documents_by_source_kind: { statute: 412_903, case_law: 766_661, convention: 96_211, constit: 8_742 },
};

export const SOMMAIRE_BIBLIOTHEQUE: LegalLibraryTocEntryDto[] = [
  { id: "toc-civ", jurisdiction_id: "FR", source_id: "dila-legifrance-open-data", source_kind: "statute", title: "Code civil (aperçu)", path: ["Code civil (aperçu)"], parent_path: [], depth: 0 },
  { id: "toc-civ-1", jurisdiction_id: "FR", source_id: "dila-legifrance-open-data", source_kind: "statute", title: "Livre Ier : Des personnes", path: ["Code civil (aperçu)", "Livre Ier"], parent_path: ["Code civil (aperçu)"], depth: 1 },
  { id: "toc-trav", jurisdiction_id: "FR", source_id: "dila-legifrance-open-data", source_kind: "statute", title: "Code du travail (aperçu)", path: ["Code du travail (aperçu)"], parent_path: [], depth: 0 },
];
