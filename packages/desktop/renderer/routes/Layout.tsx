import { Outlet } from "react-router-dom";
import { TopBar } from "@/components/layout/TopBar";
import { Sidebar } from "@/components/layout/Sidebar";
import { AssistantHost } from "@/components/alia/AssistantHost";
import { LegalPackUpdateBanner } from "@/components/LegalPackUpdateBanner";
import { AppUpdateBanner } from "@/components/common/AppUpdateBanner";
import { PraxiaLinkClientBanner } from "@/components/layout/PraxiaLinkClientBanner";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { GuidedTour } from "@/components/tour/GuidedTour";
import { useMailAutoSync } from "@/hooks/useMailAutoSync";
import { useDeadlineReminders } from "@/hooks/useDeadlineReminders";
import { DownloadProgressProvider } from "@/hooks/useDownloadProgress";

export function Layout() {
  useMailAutoSync();
  useDeadlineReminders();
  return (
    <DownloadProgressProvider>
    <div
      className="flex h-screen w-screen flex-col bg-background text-foreground"
      style={{ fontFamily: "Inter, system-ui, sans-serif" }}
    >
      <a
        href="#main-content"
        className="absolute left-2 top-2 z-50 -translate-y-16 rounded-md bg-primary px-3 py-2 text-[12.5px] text-primary-foreground focus:translate-y-0"
      >
        Aller au contenu principal
      </a>
      <AppUpdateBanner />
      <PraxiaLinkClientBanner />
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main id="main-content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col overflow-auto bg-background">
          <LegalPackUpdateBanner />
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
          {/* Surface assistant persistante : runtime gardé monté, affiché seulement sur /assistant. */}
          <AssistantHost />
        </main>
      </div>
      <GuidedTour />
    </div>
    </DownloadProgressProvider>
  );
}
