import { HashRouter, Route, Routes, Navigate } from "react-router-dom";
import { ThemeProvider } from "./components/theme/ThemeProvider";
import { AliaProvider } from "./components/alia/AliaProvider";
import { CommandPaletteProvider } from "./components/command-palette/CommandPaletteProvider";
import { GlobalShortcuts } from "./components/shortcuts/GlobalShortcuts";
import { Layout } from "./routes/Layout";
import { NotFoundRoute } from "./routes/NotFoundRoute";
import { DashboardRoute } from "./routes/DashboardRoute";
import { CasesRoute } from "./routes/CasesRoute";
import { CaseDetailRoute } from "./routes/CaseDetailRoute";
import { AgendaRoute } from "./routes/AgendaRoute";
import { ClientsRoute } from "./routes/ClientsRoute";
import { ClientDetailRoute } from "./routes/ClientDetailRoute";
import { ClientOverviewTab } from "./routes/client-detail/ClientOverviewTab";
import { ClientAffairesTab } from "./routes/client-detail/ClientAffairesTab";
import { ClientMessagesTab } from "./routes/client-detail/ClientMessagesTab";
import { OverviewTab } from "./routes/case-detail/OverviewTab";
import { PiecesTab } from "./routes/case-detail/PiecesTab";
import { ConclusionsTab } from "./routes/case-detail/ConclusionsTab";
import { NotesTab } from "./routes/case-detail/NotesTab";
import { FeesTab } from "./routes/case-detail/FeesTab";
import { ConformityTab } from "./routes/case-detail/ConformityTab";
import { DocumentReaderRoute } from "./routes/case-detail/DocumentReaderRoute";
import { LibraryRoute } from "./routes/LibraryRoute";
import { InboxRoute } from "./routes/InboxRoute";
import { TeamRoute } from "./routes/TeamRoute";
import { AgentBuilderRoute } from "./routes/AgentBuilderRoute";
import { SettingsLayout } from "./routes/SettingsLayout";
import { OnboardingGate } from "./components/onboarding/OnboardingGate";
import { LicenseGate } from "./components/licensing/LicenseGate";
import { LockGate } from "./components/security/LockGate";

export function App() {
  return (
    <ThemeProvider>
    <AliaProvider>
    <HashRouter>
    <CommandPaletteProvider>
      <GlobalShortcuts />
      <OnboardingGate>
      <LicenseGate>
      <LockGate>
      <div data-testid="app-root">
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardRoute />} />
            <Route path="cases" element={<CasesRoute />} />
            {/* /cases/new ouvre directement le dialog de création (CTA « Nouveau dossier »
                de la sidebar). Doit précéder cases/:id : sinon « new » est pris pour un id
                de dossier → détail introuvable → redirection vers la liste (CTA mort). */}
            <Route path="cases/new" element={<CasesRoute />} />
            <Route path="agenda" element={<AgendaRoute />} />
            <Route path="clients" element={<ClientsRoute />} />
            <Route path="clients/new" element={<ClientsRoute />} />
            <Route path="clients/:id" element={<ClientDetailRoute />}>
              <Route index element={<ClientOverviewTab />} />
              <Route path="affaires" element={<ClientAffairesTab />} />
              <Route path="messages" element={<ClientMessagesTab />} />
            </Route>
            <Route path="cases/:id" element={<CaseDetailRoute />}>
              <Route index element={<OverviewTab />} />
              <Route path="pieces" element={<PiecesTab />} />
              <Route path="pieces/:docId" element={<DocumentReaderRoute />} />
              <Route path="notes" element={<NotesTab />} />
              <Route path="conclusions" element={<ConclusionsTab />} />
              <Route path="fees" element={<FeesTab />} />
              {/* Surface rendue (et gardée montée) par CaseDetailRoute — élément nul ici. */}
              <Route path="assistant" element={null} />
              <Route path="conformity" element={<ConformityTab />} />
            </Route>
            <Route path="library" element={<LibraryRoute />} />
            <Route path="messages" element={<InboxRoute />} />
            {/* Surface rendue (et gardée montée) par Layout via AssistantHost — élément nul ici. */}
            <Route path="assistant" element={null} />
            <Route path="team" element={<TeamRoute />} />
            <Route path="agent-builder/:id" element={<AgentBuilderRoute />} />
            {/* /settings → redirect to default section */}
            <Route path="settings" element={<Navigate to="/settings/profile" replace />} />
            {/* /settings/:section — SettingsLayout reads the :section param internally */}
            <Route path="settings/:section" element={<SettingsLayout />} />
          </Route>
          <Route path="*" element={<NotFoundRoute />} />
        </Routes>
      </div>
      </LockGate>
      </LicenseGate>
      </OnboardingGate>
    </CommandPaletteProvider>
    </HashRouter>
    </AliaProvider>
    </ThemeProvider>
  );
}
