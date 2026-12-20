import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { FileText } from "lucide-react";
import { DangerReset } from "@/components/settings/DangerReset";
import { AdvancedSection } from "@/routes/settings/AdvancedSection";
import { CalendarCard } from "@/routes/case-detail/overview/CalendarCard";
import { TasksCard } from "@/routes/case-detail/overview/TasksCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { StatCard } from "@/components/common/StatCard";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { Avatar, type AvatarTone } from "@/components/common/Avatar";
import { CitationChip } from "@/components/citations/CitationChip";
import { ClientsTable, type ClientRow } from "@/components/clients/ClientsTable";
import { AffairesListTable } from "@/components/affaires/AffairesKanban";
import { CaseDetailHeader } from "@/components/cases/CaseDetailHeader";

vi.mock("@/hooks/useModels", () => ({ useModels: () => ({ data: [], loading: false, error: null }) }));
vi.mock("@/hooks/useCases", () => ({ useCases: () => ({ data: [], loading: false, error: null }) }));
vi.mock("@/components/layout/useNotifications", () => ({
  useNotifications: () => ({
    items: [],
    unread: 3,
    reload: () => Promise.resolve(),
    markRead: () => Promise.resolve(),
    markAllRead: () => Promise.resolve(),
  }),
}));
vi.mock("@/components/command-palette/CommandPaletteProvider", () => ({ useCommandPalette: () => ({ open: () => {} }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null, loading: false, error: null, reload: () => {} }) }));
vi.mock("@/hooks/useAccountIdentity", () => ({ useAccountIdentity: () => ({ identity: null, loading: false, unavailable: true }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Renvoie les classes demandées qui MANQUENT sur l'élément (liste vide = tout est présent). */
function classesOf(el: Element, ...wanted: string[]): string[] {
  return wanted.filter((c) => !el.classList.contains(c));
}

const RAW_PALETTE = /\b(?:text|bg|border|ring)-(?:red|emerald|amber|blue|rose|zinc)-\d{2,3}\b/;

const deadlines = {
  deadlines: [{ id: "d1", cabinet_id: "c", case_id: "k", label: "Dépôt des conclusions", due_date: "2099-01-15", created_at: "x", kind: "echeance" as const, source_document_id: null, source_excerpt: null, done_at: null }],
  loading: false,
  error: null,
  add: () => Promise.resolve(),
  update: () => Promise.resolve(),
  remove: () => Promise.resolve(),
};
const tasks = {
  tasks: [{ id: "t1", cabinet_id: "c", case_id: "k", title: "Relire la pièce 3", done: false, created_at: "x" }],
  loading: false,
  error: null,
  add: () => Promise.resolve(),
  toggle: () => Promise.resolve(),
  remove: () => Promise.resolve(),
};

describe("zone sensible", () => {
  it("Réinitialiser : variante destructive, plus de text-red-700", () => {
    render(<DangerReset />);
    const b = screen.getByRole("button", { name: "Réinitialiser Praxia sur ce Mac" });
    expect(b.className).not.toMatch(/red-700|red-50/);
    expect(classesOf(b, "bg-destructive")).toEqual([]);
  });
});

describe("champs et interrupteurs nommés", () => {
  it("échéances, tâches, interrupteur de métriques", () => {
    render(
      <>
        <CalendarCard deadlines={deadlines} />
        <TasksCard tasks={tasks} />
        <AdvancedSection />
      </>,
    );
    for (const n of ["Libellé de l'échéance", "Date de l'échéance", "Nouvelle tâche"]) {
      expect(screen.getByLabelText(n)).toBeTruthy();
    }
    expect(screen.getByRole("switch", { name: "Métriques d'usage anonymisées" })).toBeTruthy();
  });
});

describe("cibles tactiles", () => {
  it("échéances et tâches : 32 px minimum, zone 44 px", () => {
    render(
      <>
        <CalendarCard deadlines={deadlines} />
        <TasksCard tasks={tasks} />
      </>,
    );
    for (const name of [
      "Supprimer l'échéance « Dépôt des conclusions »",
      "Ajouter l'échéance",
      "Supprimer la tâche « Relire la pièce 3 »",
      "Marquer « Relire la pièce 3 » comme faite",
      "Ajouter",
    ]) {
      const b = screen.getByRole("button", { name });
      expect(classesOf(b, "size-8", "hit-44"), name).toEqual([]);
    }
  });

  it("les actions de suppression apparaissent aussi au clavier", () => {
    render(<CalendarCard deadlines={deadlines} />);
    expect(classesOf(screen.getByRole("button", { name: "Supprimer l'échéance « Dépôt des conclusions »" }), "focus-visible:opacity-100")).toEqual([]);
  });
});

describe("tokens sémantiques", () => {
  it.each(["success", "warning", "error", "info"] as const)("StatusBadge %s : pas de palette brute, texte lisible", (tone) => {
    render(<StatusBadge tone={tone}>Libellé</StatusBadge>);
    const el = screen.getByText("Libellé");
    expect(el.className).not.toMatch(RAW_PALETTE);
    expect(classesOf(el, "text-foreground", `bg-${tone}/10`, `border-${tone}/40`)).toEqual([]);
    expect(el.className).not.toMatch(/text-\[11\.5px\]/);
  });

  it.each(["success", "warning", "info", "destructive"] as const)("StatCard %s : pas de palette brute", (accent) => {
    const { container } = render(<StatCard icon={FileText} label="L" value="1" accent={accent} />);
    expect(container.innerHTML).not.toMatch(RAW_PALETTE);
  });
});

describe("navigation et badges", () => {
  it("liens de navigation : anneau de focus shadcn", () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    );
    expect(classesOf(screen.getByRole("link", { name: "Réglages" }), "focus-visible:ring-2")).toEqual([]);
  });

  it("badge de notifications : 11 px, fond destructive lisible", () => {
    render(
      <MemoryRouter>
        <TopBar />
      </MemoryRouter>,
    );
    const badge = screen.getByLabelText("3 notification(s) non lue(s)");
    expect(classesOf(badge, "bg-destructive", "text-destructive-foreground", "text-[11px]")).toEqual([]);
    expect(badge.className).not.toMatch(/bg-red-500|text-white|text-\[9px\]/);
  });
});

describe("lot 5 UX-2 : cibles d'au moins 24 px", () => {
  it("champs d'ajout d'échéance et de tâche : 24 px de haut minimum", () => {
    render(
      <>
        <CalendarCard deadlines={deadlines} />
        <TasksCard tasks={tasks} />
      </>,
    );
    for (const n of ["Libellé de l'échéance", "Date de l'échéance", "Nouvelle tâche"]) {
      expect(classesOf(screen.getByLabelText(n), "min-h-6"), n).toEqual([]);
    }
  });

  it("pastille de citation : 24 px de haut minimum", () => {
    render(<CitationChip label="convocation.txt" onOpen={() => {}} />);
    expect(classesOf(screen.getByRole("button", { name: "Ouvrir la pièce convocation.txt" }), "min-h-6")).toEqual([]);
  });

  it("fil d'Ariane « Affaires » : 24 px de haut ; onglets sur une ligne", () => {
    render(
      <MemoryRouter>
        <CaseDetailHeader
          case_={{ id: "c1", client: "Durand", initials: "DM", tone: "primary", ref: "AFF-1", matter: "Dossier client", pieces: 0, updated: "i", jurisdiction: "FR" }}
        />
      </MemoryRouter>,
    );
    expect(classesOf(screen.getByRole("link", { name: "Affaires" }), "min-h-6")).toEqual([]);
    expect(classesOf(screen.getByRole("link", { name: /Vue d'ensemble/ }), "whitespace-nowrap")).toEqual([]);
  });
});

describe("lot 5 UX-6 : initiales des clients lisibles (tokens, texte au premier plan)", () => {
  it.each<AvatarTone>(["primary", "blue", "emerald", "amber", "rose", "default"])("Avatar %s : pas de palette brute, texte text-foreground", (tone) => {
    render(<Avatar initials="DM" tone={tone} />);
    const el = screen.getByText("DM");
    expect(el.className).not.toMatch(RAW_PALETTE);
    expect(classesOf(el, "text-foreground")).toEqual([]);
  });
});

describe("ouverture au clavier : lien sur le nom", () => {
  it("tâches : chaque case porte le nom de sa tâche", () => {
    render(<TasksCard tasks={{ ...tasks, tasks: [...tasks.tasks, { ...tasks.tasks[0]!, id: "t2", title: "Appeler le greffe", done: true }] }} />);
    expect(screen.getByRole("button", { name: "Marquer « Relire la pièce 3 » comme faite" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Marquer « Appeler le greffe » comme non faite" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Supprimer la tâche « Appeler le greffe »" })).toBeTruthy();
  });

  it("clients : le nom est un lien vers la fiche", () => {
    render(
      <MemoryRouter>
        <ClientsTable
          clients={[
            {
              id: "cl1", cabinet_id: "c", name: "SCI Les Tilleuls", kind: "company", contact: null, phone: null, emails: [],
              address_line: null, postal_code: null, city: null, siret: null, notes: null, affairesCount: 2,
            } as unknown as ClientRow,
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "SCI Les Tilleuls" }).getAttribute("href")).toBe("/clients/cl1");
  });

  it("liste des affaires (vue tableau) : la référence est un lien vers l'affaire", () => {
    render(
      <MemoryRouter>
        <AffairesListTable
          affaires={[{ id: "a1", reference: "REF-1", matter: "Litige", workflow_status: "intake", created_at: "2026-01-01T00:00:00.000Z" }]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "REF-1" }).getAttribute("href")).toBe("/cases/a1");
  });
});

