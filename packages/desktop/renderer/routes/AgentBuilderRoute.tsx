// packages/desktop/renderer/routes/AgentBuilderRoute.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  ReactFlow, ReactFlowProvider, Background, Controls, addEdge,
  useNodesState, useEdgesState, useReactFlow,
  type Connection, type Edge, type Node, type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowLeft, Play, Clock, Send, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAgentDef } from "@/hooks/useAgentDefs";
import { usePremium } from "@/hooks/usePremium";
import { updateAgentDef, testAgent, listRuns, type RunEvent } from "@/lib/api/agents";
import { FlowNode } from "@/components/agent-builder/FlowNode";
import { BlocksLibrary } from "@/components/agent-builder/BlocksLibrary";
import { TestRunPanel } from "@/components/agent-builder/TestRunPanel";
import { RunHistoryPanel, type RunRow } from "@/components/agent-builder/RunHistoryPanel";
import { NodeConfigSheet, type ConfigNode } from "@/components/agent-builder/NodeConfigSheet";
import type { RefSource } from "@/components/agent-builder/ChipInput";
import { NodeContextMenu, type MenuEntry } from "@/components/agent-builder/NodeContextMenu";
import { NodeMenuContext } from "@/components/agent-builder/node-menu-context";
import { toReactFlow, fromReactFlow, type PraxiaNodeData, type AgentStatus } from "@/lib/agents/graph";
import { defaultConfig } from "@/lib/agents/node-config";
import { relativeTime } from "@/lib/agents/format";
import { getAgentRunReadiness } from "@/lib/agents/readiness";
import { messageUtilisateur } from "@/lib/api/user-message";

const STATUS_LABEL: Record<string, string> = { active: "Publié", paused: "En pause", draft: "Brouillon" };

const nodeTypes = { praxia: FlowNode } satisfies NodeTypes;
let nodeSeq = 0;
const nextId = () => `n${Date.now()}_${nodeSeq++}`;

function useColorMode(): "light" | "dark" {
  const get = () => (document.documentElement.classList.contains("dark") ? "dark" : "light");
  const [mode, setMode] = useState<"light" | "dark">(get);
  useEffect(() => {
    const obs = new MutationObserver(() => setMode(get()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return mode;
}

function Canvas() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data, loading, error } = useAgentDef(id);
  const { screenToFlowPosition, deleteElements } = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<PraxiaNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [status, setStatus] = useState<AgentStatus>("draft");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [runEvents, setRunEvents] = useState<RunEvent[] | null>(null);
  const [running, setRunning] = useState(false);
  const [runs, setRuns] = useState<RunRow[] | null>(null);
  const [configNode, setConfigNode] = useState<ConfigNode | null>(null);
  const [lastOutputs, setLastOutputs] = useState<Record<string, unknown>>({});
  const [menu, setMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null);
  const [meta, setMeta] = useState<{ updated_at: string | null; published_version: number }>({ updated_at: null, published_version: 0 });
  const colorMode = useColorMode();
  const { premium } = usePremium();
  const currentGraph = useMemo(() => fromReactFlow(nodes, edges), [nodes, edges]);
  const runReadiness = useMemo(() => getAgentRunReadiness(currentGraph), [currentGraph]);

  // Seed the canvas once per loaded agent. Keyed by id (not `data` identity) so an
  // unstable `data` reference cannot trigger a setNodes→re-render→re-seed loop.
  const seededFor = useRef<string | null>(null);
  useEffect(() => {
    if (data && seededFor.current !== data.id) {
      seededFor.current = data.id;
      const rf = toReactFlow(data.graph);
      setNodes(rf.nodes);
      setEdges(rf.edges);
      setStatus(data.status);
      setMeta({ updated_at: data.updated_at, published_version: data.published_version });
    }
  }, [data, setNodes, setEdges]);

  useEffect(() => {
    setRunEvents(null);
    setRuns(null);
    setConfigNode(null);
    setMenu(null);
    setLastOutputs({});
    setSaved(false);
    setRunning(false);
  }, [id]);

  const onConnect = useCallback((c: Connection) => setEdges((eds) => addEdge(c, eds)), [setEdges]);

  const onDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    const raw = event.dataTransfer.getData("application/praxia-block");
    if (!raw) return;
    const block = JSON.parse(raw) as { kind: PraxiaNodeData["kind"]; type: string; label: string };
    const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    setNodes((nds) => nds.concat({
      id: nextId(), type: "praxia", position,
      data: { kind: block.kind, subtype: block.type, label: block.label, config: defaultConfig(block.kind, block.type) },
    }));
  }, [screenToFlowPosition, setNodes]);

  const onDragOver = useCallback((e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }, []);

  const onNodeClick = useCallback((_e: React.MouseEvent, n: Node<PraxiaNodeData>) => {
    setConfigNode({ id: n.id, kind: n.data.kind, type: n.data.subtype, label: n.data.label, config: (n.data.config as Record<string, unknown>) ?? {} });
  }, []);
  const applyConfig = useCallback((config: Record<string, unknown>) => {
    if (!configNode) return;
    setNodes((nds) => nds.map((n) => n.id === configNode.id ? { ...n, data: { ...n.data, config } } : n));
    setConfigNode(null);
  }, [configNode, setNodes]);

  // Données insérables dans le node ouvert : ses ancêtres (remontée transitive via edges)
  // + les champs de leur dernière sortie de test (sinon liste vide).
  const configSources = useMemo<RefSource[]>(() => {
    if (!configNode) return [];
    const keep = new Set<string>();
    let added = true;
    while (added) {
      added = false;
      for (const e of edges) {
        const targetKept = e.target === configNode.id || keep.has(e.target);
        if (targetKept && e.source !== configNode.id && !keep.has(e.source)) { keep.add(e.source); added = true; }
      }
    }
    return nodes.filter((n) => keep.has(n.id)).map((n) => {
      const out = lastOutputs[n.id];
      const fields = out && typeof out === "object" && !Array.isArray(out) ? Object.keys(out) : [];
      return { nodeId: n.id, label: n.data.label, fields };
    });
  }, [configNode, edges, nodes, lastOutputs]);

  const onTest = useCallback(async (untilNodeId?: string) => {
    if (!id) return;
    if (!runReadiness.canRun) {
      setRunEvents(null);
      setRuns(null);
      setConfigNode(null);
      setMenu(null);
      setRunning(false);
      return;
    }
    setRuns(null);
    setConfigNode(null);
    setMenu(null);
    setLastOutputs({});
    setRunEvents([]); setRunning(true);
    try {
      const testOptions = untilNodeId ? { graph: currentGraph, untilNodeId } : { graph: currentGraph };
      await testAgent(id, (e) => {
        setRunEvents((prev) => [...(prev ?? []), e]);
        if (e.type === "node-done" && e.nodeId) setLastOutputs((m) => ({ ...m, [e.nodeId!]: e.output }));
      }, testOptions);
    }
    catch (err) { setRunEvents((prev) => [...(prev ?? []), { type: "node-error", label: "Connexion", error: messageUtilisateur(err, "La connexion a échoué.") }, { type: "run-done", status: "error" }]); }
    finally { setRunning(false); }
  }, [id, currentGraph, runReadiness.canRun]);

  // --- Node context menu actions ---
  const openMenu = useCallback((nodeId: string, x: number, y: number) => setMenu({ nodeId, x, y }), []);
  const openConfigFor = useCallback((nodeId: string) => {
    setNodes((nds) => {
      const n = nds.find((x) => x.id === nodeId);
      if (n) setConfigNode({ id: n.id, kind: n.data.kind, type: n.data.subtype, label: n.data.label, config: (n.data.config as Record<string, unknown>) ?? {} });
      return nds;
    });
  }, [setNodes]);
  const duplicateNode = useCallback((nodeId: string) => {
    setNodes((nds) => {
      const n = nds.find((x) => x.id === nodeId);
      if (!n) return nds;
      return nds.concat({
        id: nextId(), type: "praxia",
        position: { x: n.position.x + 48, y: n.position.y + 48 },
        data: { ...n.data, config: { ...(n.data.config) } },
      });
    });
  }, [setNodes]);
  const toggleDisabled = useCallback((nodeId: string) => {
    setNodes((nds) => nds.map((n) => n.id === nodeId ? { ...n, data: { ...n.data, disabled: !n.data.disabled } } : n));
  }, [setNodes]);
  const deleteNode = useCallback((nodeId: string) => {
    void deleteElements({ nodes: [{ id: nodeId }] });
  }, [deleteElements]);

  const menuItems = useMemo<MenuEntry[]>(() => {
    if (!menu) return [];
    const node = nodes.find((n) => n.id === menu.nodeId);
    const isDisabled = Boolean(node?.data.disabled);
    return [
      { label: "Ouvrir les réglages", shortcut: "⏎", onClick: () => openConfigFor(menu.nodeId) },
      { label: "Exécuter ce module", shortcut: "▶", onClick: () => void onTest(menu.nodeId) },
      { label: "Dupliquer", shortcut: "⌘D", onClick: () => duplicateNode(menu.nodeId) },
      { label: isDisabled ? "Activer" : "Désactiver", shortcut: "D", onClick: () => toggleDisabled(menu.nodeId) },
      "separator",
      { label: "Supprimer", shortcut: "Del", destructive: true, onClick: () => deleteNode(menu.nodeId) },
    ];
  }, [menu, nodes, openConfigFor, duplicateNode, toggleDisabled, deleteNode, onTest]);

  const onNodeContextMenu = useCallback((e: React.MouseEvent, n: Node<PraxiaNodeData>) => {
    e.preventDefault();
    setMenu({ nodeId: n.id, x: e.clientX, y: e.clientY });
  }, []);

  const persist = useCallback(async (nextStatus: AgentStatus) => {
    if (!id || !data) return;
    setSaving(true); setSaved(false);
    try {
      const dto = await updateAgentDef(id, {
        name: data.name, description: data.description, system_prompt: data.system_prompt, model: data.model,
        graph: currentGraph, status: nextStatus,
      });
      setStatus(nextStatus); setSaved(true);
      setMeta({ updated_at: dto.updated_at, published_version: dto.published_version });
    } finally { setSaving(false); }
  }, [id, data, currentGraph]);

  const onHistory = useCallback(async () => {
    if (!id) return;
    setRunEvents(null);
    setRunning(false);
    setConfigNode(null);
    setMenu(null);
    const res = await listRuns(id);
    setRuns(res.data as RunRow[]);
  }, [id]);

  if (loading) return <div className="p-12 text-sm text-muted-foreground">Chargement de l'agent…</div>;
  if (error || !data) {
    return (
      <div className="p-12 space-y-4">
        <p className="text-sm text-destructive">Cet agent n'a pas pu être chargé : il a peut-être été supprimé, ou Praxia ne répond pas sur ce poste.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => navigate("/team")}>
          <ArrowLeft strokeWidth={1.5} /> Retour à l'équipe IA
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="h-14 border-b border-border bg-card px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <button type="button" aria-label="Retour" onClick={() => navigate("/team")} className="text-muted-foreground hover:text-foreground">
            <ArrowLeft size={16} strokeWidth={1.5} />
          </button>
          <div>
            <h1 className="text-[15px] font-semibold text-foreground">{data.name}</h1>
            <div className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
              <span className="rounded px-1.5 py-0.5 bg-muted text-foreground">{STATUS_LABEL[status]}</span>
              <span>· enregistré {relativeTime(meta.updated_at)}</span>
              {meta.published_version > 0 && <span>· v{meta.published_version} publiée</span>}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {saved && <span className="inline-flex items-center gap-1 text-[12px] text-emerald-600 dark:text-emerald-400"><Check size={13} strokeWidth={1.5} /> Enregistré</span>}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void onTest()}
            disabled={!runReadiness.canRun}
            title={runReadiness.canRun ? "Tester le brouillon actuel" : runReadiness.reason ?? undefined}
          >
            <Play strokeWidth={1.5} /> Tester
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void onHistory()}><Clock strokeWidth={1.5} /> Historique</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void persist("draft")} disabled={saving}>Enregistrer</Button>
          <Button type="button" size="sm" onClick={() => void persist("active")} disabled={saving}><Send strokeWidth={1.5} /> Publier</Button>
        </div>
      </div>

      {!runReadiness.canRun && runReadiness.reason && (
        <div className="border-b border-border bg-amber-50/50 px-4 py-2 text-[12px] text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
          {runReadiness.reason}
        </div>
      )}

      <NodeMenuContext.Provider value={{ open: openMenu, runNode: (nid) => void onTest(nid) }}>
        <div className="flex flex-1 min-h-0">
          <BlocksLibrary />
          <div ref={wrapper} className="flex-1 relative" onDrop={onDrop} onDragOver={onDragOver}>
            <ReactFlow
              nodes={nodes} edges={edges}
              onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
              onNodeClick={onNodeClick} onNodeContextMenu={onNodeContextMenu}
              nodeTypes={nodeTypes} colorMode={colorMode} fitView proOptions={{ hideAttribution: true }}
            >
              <Background gap={16} />
              <Controls />
            </ReactFlow>
            {runEvents && <TestRunPanel events={runEvents} running={running} onClose={() => setRunEvents(null)} />}
            {runs && <RunHistoryPanel runs={runs} premium={premium} onClose={() => setRuns(null)} />}
            {configNode && (
              <NodeConfigSheet open node={configNode} sources={configSources} onSave={applyConfig} onClose={() => setConfigNode(null)} />
            )}
            {menu && <NodeContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />}
          </div>
        </div>
      </NodeMenuContext.Provider>
    </div>
  );
}

export function AgentBuilderRoute() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}
