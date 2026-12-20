// Praxia — v2 redesign screens (shadcn / Linear / Vercel aesthetic)
// Mounted by Praxia App v2.html. Mockup only — source files untouched.

// ────────────────────────────────────────────────────────────
// Inline Lucide icon subset (stroke 1.5)
// ────────────────────────────────────────────────────────────
const Sv = ({ d, size = 16, sw = 1.5, paths }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
       strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
    {paths ? paths : <path d={d} />}
  </svg>
);
const I = {
  Search:   (p) => <Sv {...p} paths={<><circle cx="11" cy="11" r="6"/><path d="M16 16l5 5"/></>} />,
  Plus:     (p) => <Sv {...p} paths={<path d="M12 5v14M5 12h14"/>} sw={2} />,
  Folder:   (p) => <Sv {...p} paths={<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/>} />,
  File:     (p) => <Sv {...p} paths={<><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z"/><path d="M14 3v5h5"/></>} />,
  FileText: (p) => <Sv {...p} paths={<><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z"/><path d="M14 3v5h5M8 13h8M8 17h6"/></>} />,
  Book:     (p) => <Sv {...p} paths={<><path d="M4 4h10a4 4 0 014 4v12H8a4 4 0 01-4-4V4z"/><path d="M4 16a4 4 0 014-4h10"/></>} />,
  Users:    (p) => <Sv {...p} paths={<><circle cx="9" cy="9" r="3"/><path d="M3 20a6 6 0 0112 0"/><circle cx="17" cy="10" r="2.5"/><path d="M15 20a5 5 0 015-5"/></>} />,
  Settings: (p) => <Sv {...p} paths={<><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z"/></>} />,
  Shield:   (p) => <Sv {...p} paths={<path d="M12 3l8 3v6c0 4.5-3.5 8-8 9-4.5-1-8-4.5-8-9V6l8-3z"/>} />,
  ShieldCheck: (p) => <Sv {...p} paths={<><path d="M12 3l8 3v6c0 4.5-3.5 8-8 9-4.5-1-8-4.5-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5L16 10"/></>} />,
  Check:    (p) => <Sv {...p} paths={<path d="M5 12.5L9.5 17 19 7"/>} />,
  CheckCircle: (p) => <Sv {...p} paths={<><circle cx="12" cy="12" r="9"/><path d="M8 12.5L11 15.5 16 10"/></>} />,
  Alert:    (p) => <Sv {...p} paths={<><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/></>} />,
  Clock:    (p) => <Sv {...p} paths={<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>} />,
  Send:     (p) => <Sv {...p} paths={<><path d="M21 3l-9 18-3-8-8-3 20-7z"/></>} />,
  ArrowRight: (p) => <Sv {...p} paths={<path d="M5 12h14M13 6l6 6-6 6"/>} />,
  ChevronRight: (p) => <Sv {...p} paths={<path d="M9 5l7 7-7 7"/>} />,
  ChevronDown: (p) => <Sv {...p} paths={<path d="M5 9l7 7 7-7"/>} />,
  More:     (p) => <Sv {...p} paths={<><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/></>} />,
  Sparkle:  (p) => <Sv {...p} paths={<><path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3z"/><path d="M19 14l.8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8L19 14z"/></>} />,
  Command:  (p) => <Sv {...p} paths={<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6z"/>} />,
  Building: (p) => <Sv {...p} paths={<><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 9h.5M14.5 9h.5M9 13h.5M14.5 13h.5M9 17h.5M14.5 17h.5"/></>} />,
  Scales:   (p) => <Sv {...p} paths={<><path d="M12 4v17M5 21h14M8 8l-4 7a4 4 0 008 0L8 8zm8 0l-4 7a4 4 0 008 0l-4-7z"/><path d="M5 7l7-2 7 2"/></>} />,
  Gavel:    (p) => <Sv {...p} paths={<><path d="M14 4l6 6M11 7l6 6M9 9l6 6M6 12l6 6"/><path d="M14 14L4 24M3 21h7"/></>} />,
  Lightning: (p) => <Sv {...p} paths={<path d="M13 3L4 14h7l-1 7 9-11h-7l1-7z"/>} />,
  Download: (p) => <Sv {...p} paths={<path d="M12 4v12M6 12l6 6 6-6M4 20h16"/>} />,
  Upload:   (p) => <Sv {...p} paths={<path d="M12 20V8M6 12l6-6 6 6M4 4h16"/>} />,
  Lock:     (p) => <Sv {...p} paths={<><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></>} />,
  Filter:   (p) => <Sv {...p} paths={<path d="M3 5h18l-7 9v6l-4-2v-4L3 5z"/>} />,
  X:        (p) => <Sv {...p} paths={<path d="M6 6l12 12M18 6L6 18"/>} sw={2} />,
  Bell:     (p) => <Sv {...p} paths={<><path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16z"/><path d="M10 20a2 2 0 004 0"/></>} />,
  Inbox:    (p) => <Sv {...p} paths={<><path d="M21 13l-3-9H6l-3 9"/><path d="M3 13h6l1 3h4l1-3h6v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6z"/></>} />,
  Archive:  (p) => <Sv {...p} paths={<><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 001 1h12a1 1 0 001-1V8M10 12h4"/></>} />,
  Pencil:   (p) => <Sv {...p} paths={<path d="M16 4l4 4-11 11H5v-4L16 4z"/>} />,
  Trash:    (p) => <Sv {...p} paths={<><path d="M3 6h18M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></>} />,
  Bookmark: (p) => <Sv {...p} paths={<path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2v16z"/>} />,
  PanelLeft: (p) => <Sv {...p} paths={<><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 4v16"/></>} />,
  Calendar: (p) => <Sv {...p} paths={<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 9h18M8 3v4M16 3v4"/></>} />,
  Mail: (p) => <Sv {...p} paths={<><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></>} />,
  Workflow: (p) => <Sv {...p} paths={<><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="9" y="15" width="6" height="6" rx="1"/><path d="M6 9v3a3 3 0 003 3M18 9v3a3 3 0 01-3 3"/></>} />,
  Database: (p) => <Sv {...p} paths={<><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v6c0 1.7 4 3 9 3s9-1.3 9-3V5M3 11v6c0 1.7 4 3 9 3s9-1.3 9-3v-6"/></>} />,
  Play: (p) => <Sv {...p} paths={<path d="M6 4l14 8-14 8V4z"/>} />,
  Pause: (p) => <Sv {...p} paths={<><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></>} />,
  Branch: (p) => <Sv {...p} paths={<><circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="12" cy="19" r="2"/><path d="M6 7v3a3 3 0 003 3h6a3 3 0 003-3V7M12 13v4"/></>} />,
  Bot: (p) => <Sv {...p} paths={<><rect x="4" y="8" width="16" height="12" rx="3"/><circle cx="9" cy="14" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1" fill="currentColor" stroke="none"/><path d="M12 3v3M9 8a3 3 0 016 0M2 14h2M20 14h2"/></>} />,
  Globe: (p) => <Sv {...p} paths={<><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/></>} />,
};

// ────────────────────────────────────────────────────────────
// Shared chrome
// ────────────────────────────────────────────────────────────
function TopBar({ breadcrumb }) {
  return (
    <header className="h-12 flex items-center justify-between border-b border-zinc-200 bg-white px-4 shrink-0">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 ml-[72px]">
          <div className="size-6 rounded-md bg-zinc-900 text-white grid place-items-center">
            <I.Scales size={13} />
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-zinc-900">Praxia</span>
        </div>
        {breadcrumb && (
          <nav className="flex items-center gap-1.5 text-[13px] text-zinc-500 ml-1">
            <I.ChevronRight size={12} />
            {breadcrumb}
          </nav>
        )}
      </div>
      <div className="flex items-center gap-2">
        <button className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12px] text-zinc-600 hover:bg-zinc-50">
          <I.Search size={13} />
          <span>Rechercher…</span>
          <kbd className="ml-2 inline-flex items-center gap-0.5 rounded border border-zinc-200 bg-zinc-50 px-1 py-0.5 font-mono text-[10px] text-zinc-500">⌘K</kbd>
        </button>
        <ComplianceTrigger />
        <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100">
          <I.Bell size={15} />
        </button>
        <button className="size-8 grid place-items-center rounded-full bg-zinc-900 text-white text-[11px] font-medium">HV</button>
      </div>
    </header>
  );
}

function ComplianceTrigger() {
  return (
    <button className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-[12px] font-medium hover:bg-emerald-100/70">
      <I.ShieldCheck size={13} />
      <span>Local · 94<span className="opacity-50">/100</span></span>
    </button>
  );
}

const NAV_ITEMS = [
  { id: "dashboard", label: "Tableau de bord", icon: I.Folder },
  { id: "cases",     label: "Dossiers",        icon: I.FileText, badge: "5" },
  { id: "library",   label: "Bibliothèque",    icon: I.Book },
  { id: "inbound",   label: "Messages",        icon: I.Inbox, badge: "2" },
  { id: "team",      label: "Équipe",          icon: I.Users },
  { id: "settings",  label: "Réglages",        icon: I.Settings },
];

const RECENT_CASES = [
  { name: "Rousseau c. Lefèvre",       ref: "DOSS-4521", id: "rousseau" },
  { name: "SAS Méridien · Acquisition", ref: "DOSS-4519", id: "meridien" },
  { name: "Mme Tessier · Divorce",     ref: "DOSS-4514", id: "tessier" },
  { name: "URSSAF · Contrôle",         ref: "DOSS-4502", id: "urssaf" },
];

function Sidebar({ activeView, activeCase, collapsed = false, onToggle }) {
  if (collapsed) {
    return (
      <aside className="w-[56px] border-r border-zinc-200 bg-zinc-50/50 flex flex-col shrink-0">
        <div className="p-2 pb-1.5 flex flex-col items-center gap-1.5">
          <button
            onClick={onToggle}
            title="Déplier la barre latérale"
            className="size-9 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-200/60"
          >
            <I.PanelLeft size={15} />
          </button>
          <button
            title="Nouveau dossier"
            className="size-9 grid place-items-center rounded-md bg-zinc-900 text-white hover:bg-zinc-800"
          >
            <I.Plus size={15} />
          </button>
        </div>
        <div className="flex-1 overflow-hidden px-2 pt-2 flex flex-col gap-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                title={item.label + (item.badge ? " (" + item.badge + ")" : "")}
                className={
                  "size-9 grid place-items-center rounded-md relative " +
                  (active
                    ? "bg-zinc-900/[0.08] text-zinc-900"
                    : "text-zinc-500 hover:bg-zinc-900/[0.04] hover:text-zinc-900")
                }
              >
                <Icon size={15} />
                {item.badge && (
                  <span className="absolute top-0.5 right-0.5 min-w-[14px] h-[14px] px-1 rounded-full bg-zinc-900 text-white text-[9px] font-semibold tabular-nums inline-flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
          <div className="my-2 h-px bg-zinc-200 mx-2" />
          {RECENT_CASES.slice(0, 3).map((c) => {
            const active = activeCase === c.id;
            const initials = c.name.split(/[\s.·]+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join("").toUpperCase();
            return (
              <button
                key={c.id}
                title={c.name + " · " + c.ref}
                className={
                  "size-9 grid place-items-center rounded-md text-[10.5px] font-semibold " +
                  (active
                    ? "bg-zinc-900 text-white"
                    : "bg-zinc-200/70 text-zinc-700 hover:bg-zinc-300/70")
                }
              >
                {initials}
              </button>
            );
          })}
        </div>
        <div className="border-t border-zinc-200 p-2 flex justify-center">
          <span className="size-2 rounded-full bg-emerald-500" title="Alia · Gemma 4 26B · local" />
        </div>
      </aside>
    );
  }

  return (
    <aside className="w-[244px] border-r border-zinc-200 bg-zinc-50/50 flex flex-col shrink-0">
      <div className="p-3 pb-2 flex items-center gap-2">
        <button className="flex-1 h-9 inline-flex items-center justify-center gap-2 rounded-md bg-zinc-900 text-white text-[13px] font-medium hover:bg-zinc-800">
          <I.Plus size={14} />
          Nouveau dossier
        </button>
        <button
          onClick={onToggle}
          title="Replier la barre latérale"
          className="size-9 grid place-items-center rounded-md border border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-100"
        >
          <I.PanelLeft size={14} />
        </button>
      </div>
      <div className="px-2 flex-1 overflow-hidden">
        <div className="px-2 pt-3 pb-1.5 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-500">Navigation</div>
        <nav className="flex flex-col gap-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button key={item.id}
                className={"h-8 px-2 inline-flex items-center gap-2.5 rounded-md text-[13px] " + (
                  active
                    ? "bg-zinc-900/[0.06] text-zinc-900 font-medium"
                    : "text-zinc-600 hover:bg-zinc-900/[0.04]"
                )}>
                <Icon size={14} />
                <span className="flex-1 text-left">{item.label}</span>
                {item.badge && (
                  <span className={"text-[10.5px] font-medium tabular-nums " + (active ? "text-zinc-500" : "text-zinc-400")}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-2 pt-5 pb-1.5 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-500 flex items-center justify-between">
          <span>Dossiers récents</span>
          <I.Plus size={11} />
        </div>
        <nav className="flex flex-col gap-0.5">
          {RECENT_CASES.map((c) => {
            const active = activeCase === c.id;
            return (
              <button key={c.id}
                className={"h-7 px-2 inline-flex items-center gap-2 rounded-md text-[12.5px] " + (
                  active
                    ? "bg-zinc-900/[0.06] text-zinc-900 font-medium"
                    : "text-zinc-600 hover:bg-zinc-900/[0.04]"
                )}>
                <span className="size-1.5 rounded-full bg-zinc-300 shrink-0" />
                <span className="flex-1 text-left truncate">{c.name}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer */}
      <div className="border-t border-zinc-200 p-2.5">
        <div className="px-1.5 py-1.5 flex items-center gap-2 text-[11.5px] text-zinc-500">
          <span className="size-1.5 rounded-full bg-emerald-500" />
          <span>Alia · Gemma 4 26B · local</span>
        </div>
      </div>
    </aside>
  );
}

function MainShell({ activeView, activeCase, breadcrumb, children, sidebarCollapsed, assistant }) {
  const [collapsed, setCollapsed] = React.useState(!!sidebarCollapsed);
  return (
    <div className="flex flex-col h-full w-full bg-white text-zinc-900 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <TopBar breadcrumb={breadcrumb} />
      <div className="flex flex-1 min-h-0">
        <Sidebar activeView={activeView} activeCase={activeCase} collapsed={collapsed} onToggle={() => setCollapsed((v) => !v)} />
        <main className="flex-1 min-w-0 overflow-auto bg-white">{children}</main>
        {assistant && <AssistantSheet {...assistant} />}
      </div>

      {/* Floating Alia launcher (hidden when the sheet is open) */}
      {!assistant && (
        <button
          className="absolute bottom-5 right-5 h-12 pl-3 pr-4 inline-flex items-center gap-2 rounded-full bg-zinc-900 text-white text-[13px] font-medium shadow-lg hover:bg-zinc-800"
          title="Demander à Alia (⌘L)"
        >
          <span className="size-6 rounded-full bg-white/15 grid place-items-center">
            <I.Sparkle size={13} />
          </span>
          <span>Alia</span>
          <kbd className="ml-1 inline-flex items-center gap-0.5 rounded border border-white/20 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-white/70">⌘L</kbd>
        </button>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Assistant slide-over (Alia) — always one assistant, scope-aware
// ────────────────────────────────────────────────────────────
const ALIA_SCOPES = {
  cabinet:   { label: "Tout le cabinet",         icon: I.Building, tone: "zinc" },
  rousseau:  { label: "Rousseau c. Lefèvre",     icon: I.FileText, tone: "primary", ref: "DOSS-4521" },
  meridien:  { label: "SAS Méridien",             icon: I.FileText, tone: "blue",    ref: "DOSS-4519" },
  tessier:   { label: "Mme Tessier — Divorce",   icon: I.FileText, tone: "rose",    ref: "DOSS-4514" },
  urssaf:    { label: "URSSAF — Contrôle",       icon: I.FileText, tone: "emerald", ref: "DOSS-4502" },
  sentinelle:{ label: "Sentinelle (agent)",      icon: I.Bot,      tone: "blue" },
  redacteur: { label: "Rédacteur (agent)",       icon: I.Bot,      tone: "amber" },
};

function AssistantSheet({ scope = "cabinet", view = "chat" }) {
  const s = ALIA_SCOPES[scope] || ALIA_SCOPES.cabinet;
  const ScopeIcon = s.icon;
  return (
    <aside className="w-[420px] border-l border-zinc-200 bg-white flex flex-col shrink-0 shadow-[-12px_0_30px_-20px_rgba(20,17,14,0.18)]">
      {/* Header */}
      <header className="h-12 border-b border-zinc-200 px-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="size-7 rounded-md bg-zinc-900 text-white grid place-items-center shrink-0">
            <I.Sparkle size={13} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-zinc-900 leading-none">Alia</p>
            <p className="text-[10.5px] text-zinc-500 leading-tight mt-0.5">Local · Gemma 4 · 26B</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100" title="Historique"><I.Clock size={14} /></button>
          <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100" title="Ouvrir en plein écran"><I.PanelLeft size={14} /></button>
          <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100" title="Fermer (Esc)"><I.X size={14} /></button>
        </div>
      </header>

      {/* Scope row */}
      <div className="px-3 py-2 border-b border-zinc-100 flex items-center gap-2 shrink-0">
        <span className="text-[10.5px] tracking-wider uppercase text-zinc-500 font-medium">Contexte</span>
        <button className="inline-flex items-center gap-1.5 h-7 px-2 rounded-md border border-zinc-200 bg-zinc-50 text-[12px] text-zinc-700 hover:bg-zinc-100">
          <ScopeIcon size={11} className={
            s.tone === "primary" ? "text-zinc-900" :
            s.tone === "blue" ? "text-blue-600" :
            s.tone === "rose" ? "text-rose-600" :
            s.tone === "emerald" ? "text-emerald-600" :
            s.tone === "amber" ? "text-amber-600" :
            "text-zinc-500"
          } />
          <span className="font-medium">{s.label}</span>
          {s.ref && <code className="font-mono text-[10px] text-zinc-500">{s.ref}</code>}
          <I.ChevronDown size={10} className="text-zinc-400" />
        </button>
        {scope !== "cabinet" && (
          <button className="text-[11px] text-zinc-500 hover:text-zinc-900 ml-auto">
            Élargir au cabinet
          </button>
        )}
      </div>

      {/* Body */}
      {view === "picker"   ? <AliaScopePicker /> :
       view === "empty"    ? <AliaEmpty scope={scope} /> :
                             <AliaConversation scope={scope} />}

      {/* Input */}
      <div className="border-t border-zinc-200 p-3 shrink-0">
        <div className="rounded-xl border border-zinc-300 bg-white px-3 py-2.5 shadow-sm">
          <div className="text-[13px] text-zinc-400">Demandez à Alia…  <span className="text-zinc-400">@ pour mentionner un dossier ou un agent</span></div>
          <div className="flex items-center justify-between mt-2">
            <div className="flex items-center gap-0.5">
              <button className="size-7 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100" title="Joindre"><I.Upload size={12} /></button>
              <button className="size-7 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100" title="Mention"><span className="text-[12px] font-medium">@</span></button>
              <button className="size-7 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100" title="Bibliothèque"><I.Book size={12} /></button>
              <span className="ml-2 text-[10.5px] text-zinc-400 inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-emerald-500" /> Local
              </span>
            </div>
            <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 text-white text-[11.5px] font-medium hover:bg-zinc-800">
              Envoyer <I.Send size={11} />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

function AliaConversation({ scope }) {
  if (scope === "cabinet") {
    return (
      <div className="flex-1 overflow-auto px-4 py-4 space-y-4">
        <div className="text-[10.5px] tracking-wider uppercase text-zinc-400 font-medium">Aujourd'hui</div>

        <UserBubble>
          Combien de dossiers ont une audience dans les 15 prochains jours ?
        </UserBubble>

        <AliaAnswer>
          <p>Deux dossiers ont une audience dans les 15 prochains jours&nbsp;:</p>
          <ul className="space-y-1.5 mt-2">
            <li className="flex items-start gap-2">
              <span className="size-1.5 rounded-full bg-amber-500 mt-2 shrink-0" />
              <span><strong className="font-medium">Rousseau c. Lefèvre</strong> · TGI Paris 1<sup>re</sup> ch. — <em>4 juin (J-9)</em></span>
            </li>
            <li className="flex items-start gap-2">
              <span className="size-1.5 rounded-full bg-blue-500 mt-2 shrink-0" />
              <span><strong className="font-medium">SAS Méridien</strong> · audience exceptionnelle de plaidoiries — <em>9 juin (J-14)</em></span>
            </li>
          </ul>
          <ChipsRow chips={[
            { icon: I.FileText, label: "Ouvrir Rousseau" },
            { icon: I.FileText, label: "Ouvrir Méridien" },
            { icon: I.Calendar, label: "Voir calendrier" },
          ]} />
        </AliaAnswer>

        <UserBubble>
          @rousseau quels sont les arguments forts pour l'audience du 4 juin ?
        </UserBubble>

        <div className="text-[11px] text-zinc-500 -mb-2 flex items-center gap-1.5">
          <I.ArrowRight size={10} />
          Contexte élargi à <span className="font-medium text-zinc-900">Rousseau c. Lefèvre · DOSS-4521</span>
        </div>

        <AliaAnswer>
          <p>Trois angles d'attaque solides pour le 4 juin&nbsp;:</p>
          <ol className="mt-2 space-y-2 pl-1">
            {[
              { n: "01", t: "Réticence dolosive démontrée", d: <>par la note interne du 12 février — <em className="not-italic bg-zinc-900/[0.06] text-zinc-700 font-mono text-[11px] px-1 rounded">Pièce n°7</em></> },
              { n: "02", t: "Jurisprudence très favorable", d: <><em className="not-italic bg-zinc-900/[0.06] text-zinc-700 font-mono text-[11px] px-1 rounded">Cass. 1re civ. 18-03-2026</em> renforce la position</> },
              { n: "03", t: "Calendrier procédural maîtrisé", d: <>aucun délai de forclusion proche</> },
            ].map((p, i) => (
              <li key={i} className="flex gap-3 pl-1 border-l-2 border-zinc-200">
                <span className="text-zinc-500 font-mono text-[11px] pt-0.5 pl-3">{p.n}</span>
                <div className="flex-1"><strong className="font-medium">{p.t}</strong>, {p.d}.</div>
              </li>
            ))}
          </ol>
        </AliaAnswer>
      </div>
    );
  }

  // Per-case conversation (rousseau)
  return (
    <div className="flex-1 overflow-auto px-4 py-4 space-y-4">
      <div className="text-[10.5px] tracking-wider uppercase text-zinc-400 font-medium">Sur ce dossier</div>

      <UserBubble>
        Résume-moi la stratégie en 3 points pour l'audience.
      </UserBubble>

      <AliaAnswer>
        <ol className="space-y-2 pl-1">
          {[
            { n: "01", t: "Établir la matérialité du silence", d: "produire la note interne du 12 février (pièce n°7) et la correspondance précontractuelle." },
            { n: "02", t: "Démontrer l'intention frauduleuse", d: <>citer <em className="not-italic bg-zinc-900/[0.06] text-zinc-700 font-mono text-[11px] px-1 rounded">Cass. 1re civ. · 18-03-2026 · n°24-21.847</em>.</> },
            { n: "03", t: "Neutraliser la prescription", d: "fixer le point de départ à la découverte effective des faits (juin 2024)." },
          ].map((p, i) => (
            <li key={i} className="flex gap-3 pl-1 border-l-2 border-zinc-200">
              <span className="text-zinc-500 font-mono text-[11px] pt-0.5 pl-3">{p.n}</span>
              <div className="flex-1"><strong className="font-medium">{p.t}</strong> — {p.d}</div>
            </li>
          ))}
        </ol>
        <ChipsRow chips={[
          { icon: I.FileText, label: "Insérer dans conclusions" },
          { icon: I.Download, label: "Exporter en note" },
        ]} />
      </AliaAnswer>
    </div>
  );
}

function AliaEmpty({ scope }) {
  const suggestions = scope === "cabinet" ? [
    { icon: I.Calendar, q: "Quelles audiences cette semaine ?" },
    { icon: I.Alert,    q: "Quels dossiers ont un délai proche ?" },
    { icon: I.FileText, q: "Combien de pièces à indexer ?" },
    { icon: I.Sparkle,  q: "Que m'ont produit mes agents cette semaine ?" },
  ] : [
    { icon: I.FileText, q: "Résume la dernière pièce ajoutée." },
    { icon: I.Gavel,    q: "Jurisprudence récente pertinente ?" },
    { icon: I.Sparkle,  q: "Rédige une trame de conclusions." },
    { icon: I.Alert,    q: "Quels sont les points d'attention du dossier ?" },
  ];
  return (
    <div className="flex-1 overflow-auto px-4 py-6">
      <div className="size-12 rounded-2xl bg-zinc-900 text-white grid place-items-center mb-4">
        <I.Sparkle size={20} />
      </div>
      <h3 className="text-[16px] font-semibold text-zinc-900">Que puis-je faire pour vous ?</h3>
      <p className="text-[12.5px] text-zinc-500 mt-1 leading-relaxed">
        Posez votre question en langage naturel. Tapez <kbd className="font-mono text-[11px] bg-zinc-100 px-1 rounded">@</kbd>
        {" "}pour mentionner un dossier ou un agent.
      </p>
      <div className="mt-5 space-y-1.5">
        <p className="text-[10.5px] tracking-wider uppercase text-zinc-500 font-medium mb-1">Suggestions</p>
        {suggestions.map((s, i) => {
          const Icon = s.icon;
          return (
            <button key={i} className="w-full px-3 py-2.5 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 hover:border-zinc-300 flex items-center gap-2.5 text-left">
              <Icon size={13} className="text-zinc-500 shrink-0" />
              <span className="text-[13px] text-zinc-700">{s.q}</span>
              <I.ArrowRight size={12} className="ml-auto text-zinc-400 shrink-0" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AliaScopePicker() {
  return (
    <div className="flex-1 overflow-auto px-3 py-3">
      <div className="px-2 pb-2 text-[10.5px] tracking-wider uppercase text-zinc-500 font-medium">Choisir un contexte</div>
      <div className="space-y-3">
        <PickerGroup label="Espaces">
          <PickerRow icon={I.Building} title="Tout le cabinet" subtitle="Tous dossiers · toutes pièces" active />
          <PickerRow icon={I.Inbox}    title="Messages" subtitle="Boîte de réception du cabinet" />
        </PickerGroup>
        <PickerGroup label="Dossiers récents">
          <PickerRow icon={I.FileText} iconTone="primary" title="Rousseau c. Lefèvre"     subtitle="Civil · audience 4 juin"      refLabel="DOSS-4521" />
          <PickerRow icon={I.FileText} iconTone="blue"    title="SAS Méridien · Acquisition" subtitle="Affaires · closing J-3"     refLabel="DOSS-4519" />
          <PickerRow icon={I.FileText} iconTone="rose"    title="Mme Tessier · Divorce"    subtitle="Famille · prête"             refLabel="DOSS-4514" />
          <PickerRow icon={I.FileText} iconTone="emerald" title="URSSAF · Contrôle"        subtitle="Social · en cours"           refLabel="DOSS-4502" />
        </PickerGroup>
        <PickerGroup label="Agents">
          <PickerRow icon={I.Bot} iconTone="blue"    title="Sentinelle"  subtitle="Veille jurisprudentielle" />
          <PickerRow icon={I.Bot} iconTone="emerald" title="Indexeur"    subtitle="Indexation des pièces" />
          <PickerRow icon={I.Bot} iconTone="amber"   title="Rédacteur"   subtitle="Conclusions & contrats" />
        </PickerGroup>
      </div>
    </div>
  );
}

function PickerGroup({ label, children }) {
  return (
    <div>
      <div className="px-2 pb-1.5 text-[10.5px] tracking-wider uppercase text-zinc-400 font-medium">{label}</div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function PickerRow({ icon: Icon, iconTone = "zinc", title, subtitle, refLabel, active }) {
  const toneMap = {
    zinc: "bg-zinc-100 text-zinc-600",
    primary: "bg-zinc-900 text-white",
    blue: "bg-blue-500/10 text-blue-600",
    rose: "bg-rose-500/10 text-rose-600",
    emerald: "bg-emerald-500/10 text-emerald-600",
    amber: "bg-amber-500/10 text-amber-600",
  };
  return (
    <button className={"w-full px-2 py-2 flex items-center gap-3 rounded-md text-left " + (
      active ? "bg-zinc-900/[0.06]" : "hover:bg-zinc-50"
    )}>
      <span className={"size-7 rounded-md grid place-items-center shrink-0 " + toneMap[iconTone]}>
        <Icon size={13} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[12.5px] font-medium text-zinc-900 truncate">{title}</p>
        <p className="text-[11px] text-zinc-500 truncate">{subtitle}</p>
      </div>
      {refLabel && <code className="font-mono text-[10px] text-zinc-400 shrink-0">{refLabel}</code>}
      {active && <I.Check size={12} className="text-zinc-700 shrink-0" />}
    </button>
  );
}

function UserBubble({ children }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-[13px] text-zinc-900 leading-relaxed">
        {children}
      </div>
    </div>
  );
}

function AliaAnswer({ children }) {
  return (
    <div className="space-y-2">
      <div className="text-[10.5px] font-mono tracking-wider uppercase text-zinc-400">Alia</div>
      <div className="text-[13px] leading-relaxed text-zinc-800 space-y-2">{children}</div>
    </div>
  );
}

function ChipsRow({ chips }) {
  return (
    <div className="flex items-center gap-1.5 pt-2 flex-wrap">
      {chips.map((c, i) => {
        const Icon = c.icon;
        return (
          <button key={i} className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[11.5px] text-zinc-700 hover:bg-zinc-50">
            <Icon size={11} />
            {c.label}
          </button>
        );
      })}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Reusable bits
// ────────────────────────────────────────────────────────────
function PageHeader({ title, description, action }) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="space-y-1">
        <h1 className="text-[24px] font-semibold tracking-tight text-zinc-900 leading-tight">{title}</h1>
        {description && <p className="text-[14px] text-zinc-500">{description}</p>}
      </div>
      {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
    </div>
  );
}

function StatCard({ icon: Icon, label, value, detail, accent = "default" }) {
  const tones = {
    default:    "bg-zinc-900/[0.06] text-zinc-900",
    success:    "bg-emerald-500/10 text-emerald-600",
    warning:    "bg-amber-500/10 text-amber-600",
    info:       "bg-blue-500/10 text-blue-600",
    destructive:"bg-red-500/10 text-red-600",
  };
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 flex items-center gap-4">
      <div className={"rounded-xl p-2.5 " + tones[accent]}>
        <Icon size={20} />
      </div>
      <div className="min-w-0">
        <p className="text-[11.5px] text-zinc-500">{label}</p>
        <p className="text-[22px] font-semibold tabular-nums text-zinc-900 leading-none mt-0.5">{value}</p>
        {detail && <p className="text-[11.5px] text-zinc-500 mt-1">{detail}</p>}
      </div>
    </div>
  );
}

function StatusBadge({ tone, icon: Icon, children }) {
  const map = {
    success: "border-emerald-200 bg-emerald-50 text-emerald-700",
    warning: "border-amber-200 bg-amber-50 text-amber-700",
    error:   "border-red-200 bg-red-50 text-red-700",
    info:    "border-blue-200 bg-blue-50 text-blue-700",
    muted:   "border-zinc-200 bg-zinc-50 text-zinc-600",
  };
  return (
    <span className={"inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11.5px] font-medium " + map[tone]}>
      {Icon && <Icon size={11} />}
      {children}
    </span>
  );
}

function Card({ children, className = "" }) {
  return <div className={"rounded-xl border border-zinc-200 bg-white " + className}>{children}</div>;
}

function CardHeader({ title, description, action }) {
  return (
    <div className="px-5 py-4 border-b border-zinc-100 flex items-start justify-between gap-4">
      <div>
        <h3 className="text-[15px] font-semibold text-zinc-900">{title}</h3>
        {description && <p className="text-[12.5px] text-zinc-500 mt-0.5">{description}</p>}
      </div>
      {action}
    </div>
  );
}

function Avatar({ initials, tone = "default" }) {
  const map = {
    default: "bg-zinc-100 text-zinc-700",
    primary: "bg-zinc-900/10 text-zinc-900",
    blue:    "bg-blue-500/10 text-blue-700",
    emerald: "bg-emerald-500/10 text-emerald-700",
    amber:   "bg-amber-500/10 text-amber-700",
    rose:    "bg-rose-500/10 text-rose-700",
  };
  return (
    <span className={"inline-flex items-center justify-center size-9 rounded-full text-[12px] font-semibold " + map[tone]}>
      {initials}
    </span>
  );
}

Object.assign(window, {
  I, TopBar, Sidebar, MainShell, AssistantSheet, PageHeader, StatCard, StatusBadge, Card, CardHeader, Avatar,
  RECENT_CASES,
});
