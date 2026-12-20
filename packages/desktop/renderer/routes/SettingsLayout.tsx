import { NavLink, useParams } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import {
  SETTINGS_NAV,
  SETTINGS_META,
  type SettingsSectionId,
} from "@/lib/fixtures/settings";
import { ProfileSection } from "./settings/ProfileSection";
import { LicenseSection } from "./settings/LicenseSection";
import { ModelSection } from "./settings/ModelSection";
import { AppearanceSection } from "./settings/AppearanceSection";
import { SecuritySection } from "./settings/SecuritySection";
import { NotifsSection } from "./settings/NotifsSection";
import { CabinetSection } from "./settings/CabinetSection";
import { CaseReferenceSection } from "./settings/CaseReferenceSection";
import { TemplatesSection } from "./settings/TemplatesSection";
import { MembersSection } from "./settings/MembersSection";
import { BillingSection } from "./settings/BillingSection";
import { LibrarySettingsSection } from "./settings/LibrarySettingsSection";
import { StorageSection } from "./settings/StorageSection";
import { ConnectedSection } from "./settings/ConnectedSection";
import { WebSearchSection } from "./settings/WebSearchSection";
import { ShortcutsSection } from "./settings/ShortcutsSection";
import { ReleaseNotesSection } from "./settings/ReleaseNotesSection";
import { AdvancedSection } from "./settings/AdvancedSection";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { modelPageDescription } from "@/lib/ai-model-copy";

/** Sous-titre de « Modèle IA » : dit où tourne réellement l'assistant (lu seulement sur cette page). */
function ModelPageDescription() {
  const { status, providerName } = useAiModelSettings();
  return <>{modelPageDescription(status, providerName)}</>;
}

const ALL_IDS = new Set<string>(Object.keys(SETTINGS_META));

export function SettingsLayout() {
  const { section } = useParams<{ section?: string }>();

  // Default to "profile" if section is missing or unknown
  const activeId: SettingsSectionId =
    section && ALL_IDS.has(section)
      ? (section as SettingsSectionId)
      : "profile";

  const meta = SETTINGS_META[activeId];

  return (
    // flex-1 fills the shell (main is now a flex column); min-h-[640px] is the small-window floor
    <div className="flex flex-1 min-h-[640px] bg-background">
      {/* Settings rail — 240px, fixed width */}
      <aside className="w-[240px] border-r border-border bg-muted/40 flex flex-col shrink-0 overflow-y-auto">
        <div className="px-4 pt-5 pb-3">
          <p className="text-[15px] font-semibold text-foreground">Réglages</p>
          <p className="text-[11.5px] text-muted-foreground mt-0.5">
            Praxia · ce Mac
          </p>
        </div>
        <div className="px-2 pb-4">
          {SETTINGS_NAV.map((g) => (
            <div key={g.group} className="mb-3">
              <div className="px-2 pt-1 pb-1 text-xs font-semibold tracking-wider uppercase text-muted-foreground">
                {g.group}
              </div>
              <nav className="flex flex-col gap-0.5">
                {g.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.id}
                      to={`/settings/${item.id}`}
                      end
                      className={({ isActive }) =>
                        "h-8 px-2 inline-flex items-center gap-2.5 rounded-md text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
                        (isActive
                          ? "bg-muted/50 text-foreground font-medium"
                          : "text-muted-foreground hover:bg-muted/30")
                      }
                    >
                      <Icon size={13} strokeWidth={1.5} />
                      <span className="flex-1 text-left">{item.label}</span>
                      {item.badge && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </nav>
            </div>
          ))}
        </div>
      </aside>

      {/* Settings content area */}
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-[820px] mx-auto px-8 py-8 space-y-10">
          {/* Page header */}
          <header>
            <div className="flex items-center gap-2 text-[12px] text-muted-foreground mb-3">
              <span>Réglages</span>
              <ChevronRight size={10} strokeWidth={1.5} />
              <span>{meta.group}</span>
              <ChevronRight size={10} strokeWidth={1.5} />
              <span className="text-foreground">{meta.title}</span>
            </div>
            <h1 className="text-[24px] font-semibold tracking-tight text-foreground">
              {meta.title}
            </h1>
            <p className="text-[14px] text-muted-foreground mt-1.5 max-w-[600px]">
              {activeId === "model" ? <ModelPageDescription /> : meta.description}
            </p>
          </header>

          {/* Section dispatch */}
          {activeId === "profile" ? (
            <ProfileSection />
          ) : activeId === "license" ? (
            <LicenseSection />
          ) : activeId === "model" ? (
            <ModelSection />
          ) : activeId === "appearance" ? (
            <AppearanceSection />
          ) : activeId === "security" ? (
            <SecuritySection />
          ) : activeId === "notifs" ? (
            <NotifsSection />
          ) : activeId === "cabinet" ? (
            <>
              <CabinetSection />
              <CaseReferenceSection />
              <TemplatesSection />
            </>
          ) : activeId === "members" ? (
            <MembersSection />
          ) : activeId === "billing" ? (
            <BillingSection />
          ) : activeId === "library-settings" ? (
            <LibrarySettingsSection />
          ) : activeId === "storage" ? (
            <StorageSection />
          ) : activeId === "connected" ? (
            <ConnectedSection />
          ) : activeId === "web-search" ? (
            <WebSearchSection />
          ) : activeId === "shortcuts" ? (
            <ShortcutsSection />
          ) : activeId === "release-notes" ? (
            <ReleaseNotesSection />
          ) : activeId === "advanced" ? (
            <AdvancedSection />
          ) : null}
        </div>
      </main>
    </div>
  );
}
