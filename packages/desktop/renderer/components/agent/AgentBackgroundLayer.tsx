import { useMatch } from "react-router-dom";
import { useLegalLibraryStatus } from "@/hooks/useLegalLibraryStatus";
import {
  AGENT_SURFACE,
  listMountedCaseIds,
  useAgentShell,
} from "@/lib/agent/agent-shell-store";
import { AgentHost } from "@/components/agent/AgentHost";
import { LibraryAssistantTab } from "@/components/library/LibraryAssistantTab";
import { CaseAssistantSurface } from "@/routes/case-detail/CaseAssistantSurface";
import { CabinetAssistantContent } from "@/components/alia/CabinetAssistantContent";

/**
 * RunTimes agent montés au niveau Layout : survivent aux changements de page,
 * d'onglet et à la fermeture du panneau cabinet. Chaque surface a un hôte DOM
 * persistant (portal) pour ne jamais remonter React pendant un stream.
 */
export function AgentBackgroundLayer() {
  const onLibrary = useMatch("/library") != null;
  const caseMatch = useMatch("/cases/:id/assistant");
  const activeCaseId = caseMatch?.params?.id ?? null;

  const surfaces = useAgentShell((s) => s.surfaces);
  const library = surfaces[AGENT_SURFACE.library];
  const cabinet = surfaces[AGENT_SURFACE.cabinet];
  const mountedCaseIds = listMountedCaseIds(surfaces);

  const status = useLegalLibraryStatus();
  const jurisdictionId =
    !status.loading && status.packs && status.packs.length > 0
      ? status.packs[0]!.jurisdiction_id
      : null;

  const libraryVisible = Boolean(onLibrary && library?.visible && library.slotRect);
  const cabinetVisible = Boolean(cabinet?.visible && cabinet.slotRect);

  return (
    <>
      {library?.runtimeMounted && jurisdictionId ? (
        <AgentHost
          hostId="library-assistant-host"
          containerId="main-content"
          visible={libraryVisible}
          slotRect={library?.slotRect ?? null}
          visibleTestId="library-assistant-visible"
          backgroundTestId="library-assistant-background"
        >
          <LibraryAssistantTab jurisdictionId={jurisdictionId} />
        </AgentHost>
      ) : null}

      {mountedCaseIds.map((caseId) => {
        const key = AGENT_SURFACE.case(caseId);
        const entry = surfaces[key];
        const visible = activeCaseId === caseId && Boolean(entry?.visible && entry.slotRect);
        return (
          <AgentHost
            key={key}
            hostId={`case-assistant-host-${caseId}`}
            containerId="main-content"
            visible={visible}
            slotRect={entry?.slotRect ?? null}
            visibleTestId={`case-assistant-visible-${caseId}`}
            backgroundTestId={`case-assistant-background-${caseId}`}
          >
            <CaseAssistantSurface caseId={caseId} />
          </AgentHost>
        );
      })}

      {cabinet?.runtimeMounted ? (
        <AgentHost
          hostId="cabinet-assistant-host"
          containerId="app-workspace"
          visible={cabinetVisible}
          slotRect={cabinet?.slotRect ?? null}
          visibleTestId="cabinet-assistant-visible"
          backgroundTestId="cabinet-assistant-background"
        >
          <CabinetAssistantContent />
        </AgentHost>
      ) : null}
    </>
  );
}
