// Praxia v2 — screens

// ────────────────────────────────────────────────────────────
// 1. Dashboard — accueil
// ────────────────────────────────────────────────────────────
function DashboardScreen() {
  return (
    <MainShell activeView="dashboard">
      <div className="px-6 py-6 max-w-[1200px] mx-auto space-y-6">
        {/* Greeting */}
        <div className="space-y-1">
          <h1 className="text-[24px] font-semibold tracking-tight text-zinc-900">Bonjour Hélène,</h1>
          <p className="text-[14px] text-zinc-500">Lundi 26 mai 2026 · voici l'état de votre cabinet.</p>
        </div>

        {/* Setup banner */}
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 flex items-center gap-3">
          <I.Sparkle size={18} className="text-amber-600 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-[13.5px] font-medium text-zinc-900">Configuration à finaliser</p>
            <p className="text-[12.5px] text-zinc-600 mt-0.5">Activez le second facteur d'authentification pour votre cabinet (étape 4/5).</p>
          </div>
          <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white text-[12.5px] font-medium text-amber-700 hover:bg-amber-50">
            Continuer
            <I.ArrowRight size={12} />
          </button>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-4 gap-3">
          <StatCard icon={I.FileText}    label="Dossiers actifs"  value="5"   detail="+1 cette semaine" />
          <StatCard icon={I.Alert}       label="Pièces à valider" value="12"  detail="3 nouvelles aujourd'hui" accent="warning" />
          <StatCard icon={I.Gavel}       label="Conclusions du mois" value="8" detail="dont 2 cassation" accent="info" />
          <StatCard icon={I.ShieldCheck} label="Conformité"       value="94"  detail="3 recommandations" accent="success" />
        </div>

        {/* Bento 2 cols */}
        <div className="grid grid-cols-2 gap-3">
          {/* À traiter aujourd'hui */}
          <Card>
            <CardHeader
              title="À traiter aujourd'hui"
              description="3 actions à finaliser avant 18 h"
              action={<button className="text-[12px] text-zinc-500 hover:text-zinc-900 inline-flex items-center gap-1">Tout voir <I.ArrowRight size={11}/></button>}
            />
            <div className="divide-y divide-zinc-100">
              <TodoRow
                icon={I.Alert} tone="amber"
                title="Rousseau c. Lefèvre · pièce manquante"
                meta="Expertise comptable à indexer · DOSS-4521"
              />
              <TodoRow
                icon={I.Gavel} tone="blue"
                title="SAS Méridien — relire mémoire en cassation"
                meta="Audience J-9 · DOSS-4519"
              />
              <TodoRow
                icon={I.Send} tone="zinc"
                title="Mme Tessier — notification de l'audience"
                meta="Convention de divorce à signer · DOSS-4514"
              />
            </div>
          </Card>

          {/* Activité récente */}
          <Card>
            <CardHeader
              title="Activité récente"
              description="7 derniers événements"
            />
            <div className="px-5 py-3 space-y-3">
              {[
                { icon: I.Sparkle, text: "Alia a généré ", em: "Mémoire en défense.docx", time: "il y a 14 min" },
                { icon: I.Upload,  text: "Pièce ajoutée à ", em: "Rousseau c. Lefèvre", time: "il y a 1 h" },
                { icon: I.ShieldCheck, text: "Audit Loi 25 · ", em: "registre exporté", time: "il y a 3 h" },
                { icon: I.FileText, text: "Conclusions n°2 ouvertes par ", em: "Marin (associé)", time: "hier · 17:42" },
                { icon: I.Download, text: "Sync Légifrance — ", em: "248 textes mis à jour", time: "hier · 04:12" },
              ].map((e, i) => (
                <div key={i} className="flex items-start gap-3">
                  <span className="size-7 rounded-full bg-zinc-100 grid place-items-center text-zinc-500 shrink-0">
                    <e.icon size={13} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] text-zinc-700">{e.text}<span className="font-medium text-zinc-900">{e.em}</span></p>
                    <p className="text-[11.5px] text-zinc-400">{e.time}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Quick actions */}
        <div className="grid grid-cols-4 gap-3">
          <QuickAction icon={I.Plus}      title="Nouveau dossier"  description="Démarrer un nouveau dossier client." />
          <QuickAction icon={I.Sparkle}   title="Générer une pièce" description="Mémoire, contrat, NDA, conclusions." />
          <QuickAction icon={I.Upload}    title="Importer des PJ"   description="Indexer un lot de pièces (PDF, DOCX)." />
          <QuickAction icon={I.Book}      title="Bibliothèque"      description="Codes, jurisprudence, doctrine FR." />
        </div>
      </div>
    </MainShell>
  );
}

function TodoRow({ icon: Icon, tone, title, meta }) {
  const toneMap = {
    amber: "bg-amber-500/10 text-amber-600",
    blue:  "bg-blue-500/10 text-blue-600",
    zinc:  "bg-zinc-900/[0.06] text-zinc-700",
  };
  return (
    <div className="px-5 py-3 flex items-start gap-3 hover:bg-zinc-50/60 cursor-pointer">
      <span className={"size-8 rounded-md grid place-items-center shrink-0 " + toneMap[tone]}>
        <Icon size={14} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-medium text-zinc-900 truncate">{title}</p>
        <p className="text-[12px] text-zinc-500 mt-0.5 truncate">{meta}</p>
      </div>
      <I.ChevronRight size={14} className="text-zinc-400 mt-1" />
    </div>
  );
}

function QuickAction({ icon: Icon, title, description }) {
  return (
    <button className="text-left rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-4 py-4 transition-colors">
      <div className="flex items-start gap-3">
        <span className="size-9 rounded-lg bg-zinc-900/[0.06] grid place-items-center text-zinc-700 shrink-0">
          <Icon size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-zinc-900">{title}</p>
          <p className="text-[12px] text-zinc-500 mt-0.5 leading-tight">{description}</p>
        </div>
      </div>
    </button>
  );
}

// ────────────────────────────────────────────────────────────
// 2. Liste des dossiers
// ────────────────────────────────────────────────────────────
const CASES_DATA = [
  { client: "Rousseau, Jean", initials: "JR", tone: "primary",  ref: "DOSS-4521", matter: "Civil · Contentieux", pieces: 47, status: { tone: "warning", icon: I.Clock, label: "Audience J-9" }, updated: "il y a 2h" },
  { client: "SAS Méridien",   initials: "SM", tone: "blue",     ref: "DOSS-4519", matter: "Affaires · M&A",     pieces: 132, status: { tone: "info", icon: I.Lightning, label: "Closing J-3" }, updated: "il y a 1j" },
  { client: "Tessier, Marie", initials: "MT", tone: "rose",     ref: "DOSS-4514", matter: "Famille · Divorce",  pieces: 23, status: { tone: "success", icon: I.Check, label: "Prêt" }, updated: "il y a 3j" },
  { client: "URSSAF",         initials: "UR", tone: "emerald",  ref: "DOSS-4502", matter: "Social · Contrôle",  pieces: 18, status: { tone: "muted", icon: I.Clock, label: "En cours" }, updated: "il y a 5j" },
  { client: "Marque Esquisse",initials: "ME", tone: "amber",    ref: "DOSS-4488", matter: "PI · Opposition",     pieces: 9, status: { tone: "muted", icon: I.Clock, label: "Brouillon" }, updated: "il y a 1sem" },
];

function CasesScreen() {
  return (
    <MainShell activeView="cases">
      <div className="px-6 py-6 max-w-[1200px] mx-auto space-y-6">
        <PageHeader
          title="Dossiers"
          description="L'ensemble des dossiers clients du cabinet."
          action={
            <>
              <button className="h-9 px-3 inline-flex items-center gap-2 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-700 hover:bg-zinc-50">
                <I.Filter size={13} />
                Filtres
              </button>
              <button className="h-9 px-3.5 inline-flex items-center gap-2 rounded-md bg-zinc-900 text-white text-[13px] font-medium hover:bg-zinc-800">
                <I.Plus size={13} />
                Nouveau dossier
              </button>
            </>
          }
        />

        <div className="grid grid-cols-4 gap-3">
          <StatCard icon={I.FileText}    label="Total"             value="5"  detail="+1 cette semaine" />
          <StatCard icon={I.Lightning}   label="Actifs"            value="4"  detail="80% du portefeuille" accent="info" />
          <StatCard icon={I.Alert}       label="À traiter"         value="3"  detail="audience < 2 semaines" accent="warning" />
          <StatCard icon={I.Archive}     label="Archivés"          value="14" detail="cette année" accent="default" />
        </div>

        {/* Tabs + search */}
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-0.5 rounded-md bg-zinc-100 p-0.5">
            {[
              { id: "all",     label: "Tous",     count: 19, active: true },
              { id: "active",  label: "Actifs",   count: 5 },
              { id: "watch",   label: "À traiter",count: 3 },
              { id: "archived",label: "Archivés", count: 14 },
            ].map((t) => (
              <button key={t.id}
                className={"h-8 px-3 inline-flex items-center gap-1.5 rounded text-[12.5px] " + (
                  t.active
                    ? "bg-white text-zinc-900 font-medium shadow-sm"
                    : "text-zinc-600 hover:text-zinc-900"
                )}>
                {t.label}
                <span className={"text-[11px] " + (t.active ? "text-zinc-400" : "text-zinc-400")}>{t.count}</span>
              </button>
            ))}
          </div>
          <div className="relative w-72">
            <I.Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              placeholder="Rechercher un dossier, un client…"
              className="w-full h-9 pl-8 pr-3 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/15"
            />
          </div>
        </div>

        {/* Table */}
        <Card className="p-0 overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-zinc-50/60 border-b border-zinc-200">
              <tr className="text-left text-[11.5px] font-medium text-zinc-500 uppercase tracking-wider">
                <th className="px-4 py-2.5 w-[40px]"></th>
                <th className="py-2.5">Client</th>
                <th className="py-2.5">Réf.</th>
                <th className="py-2.5">Matière</th>
                <th className="py-2.5 text-right pr-4">Pièces</th>
                <th className="py-2.5">Statut</th>
                <th className="py-2.5">Modifié</th>
                <th className="py-2.5 w-[40px]"></th>
              </tr>
            </thead>
            <tbody>
              {CASES_DATA.map((c) => (
                <tr key={c.ref} className="border-b border-zinc-100 last:border-b-0 hover:bg-zinc-50/60 cursor-pointer">
                  <td className="px-4 py-3"><Avatar initials={c.initials} tone={c.tone} /></td>
                  <td className="py-3">
                    <div className="font-medium text-zinc-900">{c.client}</div>
                    <div className="text-[11.5px] text-zinc-500 mt-0.5">Particulier</div>
                  </td>
                  <td className="py-3"><code className="font-mono text-[11.5px] text-zinc-600 bg-zinc-100 px-1.5 py-0.5 rounded">{c.ref}</code></td>
                  <td className="py-3 text-zinc-600">{c.matter}</td>
                  <td className="py-3 pr-4 text-right tabular-nums text-zinc-700">{c.pieces}</td>
                  <td className="py-3">
                    <StatusBadge tone={c.status.tone} icon={c.status.icon}>{c.status.label}</StatusBadge>
                  </td>
                  <td className="py-3 text-zinc-500 text-[12.5px]">{c.updated}</td>
                  <td className="py-3 pr-4">
                    <button className="size-7 grid place-items-center rounded-md hover:bg-zinc-100 text-zinc-500">
                      <I.More size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </MainShell>
  );
}

// ────────────────────────────────────────────────────────────
// 3. Atelier dossier — Vue d'ensemble (Pattern B refondu)
// ────────────────────────────────────────────────────────────
function CaseDetailHeader({ activeTab }) {
  return (
    <div className="px-6 pt-5 pb-0 border-b border-zinc-200 bg-white sticky top-0 z-10">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-[12.5px] text-zinc-500 mb-3">
        <a className="hover:text-zinc-900">Dossiers</a>
        <I.ChevronRight size={11} />
        <span className="text-zinc-900">Rousseau c. Lefèvre</span>
      </nav>

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-3">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight text-zinc-900 leading-tight">Rousseau c. Lefèvre</h1>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <code className="font-mono text-[11.5px] text-zinc-600 bg-zinc-100 px-1.5 py-0.5 rounded">DOSS-4521</code>
              <span className="text-[12.5px] text-zinc-500">·</span>
              <span className="text-[12.5px] text-zinc-600">Civil · Contentieux des affaires</span>
              <span className="text-[12.5px] text-zinc-500">·</span>
              <span className="text-[12.5px] text-zinc-600">TGI Paris · 1<sup>re</sup> ch.</span>
              <StatusBadge tone="warning" icon={I.Clock}>Audience le 4 juin</StatusBadge>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-700 hover:bg-zinc-50">
            <I.Pencil size={13} />
            Modifier
          </button>
          <button className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 text-white text-[13px] font-medium hover:bg-zinc-800">
            <I.Sparkle size={13} />
            Demander à Alia
          </button>
          <button className="size-9 grid place-items-center rounded-md border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50">
            <I.More size={15} />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 mt-5 -mb-px">
        {[
          { id: "overview", label: "Vue d'ensemble" },
          { id: "pieces",   label: "Pièces", count: 47 },
          { id: "drafts",   label: "Conclusions", count: 4 },
          { id: "assistant",label: "Assistant" },
          { id: "compliance", label: "Conformité" },
        ].map((t) => {
          const active = t.id === activeTab;
          return (
            <button key={t.id}
              className={"h-9 px-3 inline-flex items-center gap-1.5 text-[13px] border-b-2 -mb-px " + (
                active
                  ? "border-zinc-900 text-zinc-900 font-medium"
                  : "border-transparent text-zinc-500 hover:text-zinc-900"
              )}>
              {t.label}
              {t.count != null && (
                <span className={"text-[11px] tabular-nums " + (active ? "text-zinc-500" : "text-zinc-400")}>{t.count}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CaseOverviewScreen() {
  return (
    <MainShell activeView="cases" activeCase="rousseau" breadcrumb={null}>
      <CaseDetailHeader activeTab="overview" />

      <div className="px-6 py-6 max-w-[1200px] mx-auto space-y-6">
        {/* Stats */}
        <div className="grid grid-cols-4 gap-3">
          <StatCard icon={I.FileText}  label="Pièces"           value="47" detail="3 ajoutées cette semaine" />
          <StatCard icon={I.Alert}     label="À valider"        value="2"  detail="expertise + correspondance" accent="warning" />
          <StatCard icon={I.Gavel}     label="Conclusions"      value="4"  detail="dernière modifiée hier" accent="info" />
          <StatCard icon={I.Clock}     label="Prochaine audience" value="J-9" detail="04 juin 2026 · 1re ch." accent="default" />
        </div>

        {/* Bento */}
        <div className="grid grid-cols-[1fr_360px] gap-3">
          {/* Synthèse + Forces/Faiblesses + Pièces clés */}
          <div className="space-y-3">
            <Card>
              <CardHeader title="Synthèse du dossier" description="Auto-générée par Alia · mise à jour il y a 1h" action={
                <button className="text-[12px] text-zinc-500 hover:text-zinc-900 inline-flex items-center gap-1">
                  <I.Sparkle size={11} /> Régénérer
                </button>
              } />
              <div className="px-5 py-4 text-[13.5px] text-zinc-700 leading-relaxed space-y-2.5">
                <p>
                  M. Rousseau, actionnaire historique de la SAS Méridien, conteste la validité du compromis
                  de cession signé le 12 mars 2026 avec la société Lefèvre. Le client invoque la
                  <strong className="text-zinc-900"> nullité pour vice du consentement</strong> (art. 1130 C. civ.)
                  sur le fondement de la <strong className="text-zinc-900">réticence dolosive</strong>.
                </p>
                <p>
                  La partie adverse oppose à titre subsidiaire la <strong className="text-zinc-900">prescription quinquennale</strong>
                  (art. 2224 C. civ.) et formule une demande reconventionnelle de 84 000 €.
                </p>
              </div>
            </Card>

            {/* Forces & faiblesses — analyse Alia */}
            <Card>
              <CardHeader
                title="Forces & faiblesses"
                description="Analyse stratégique du dossier · Alia"
                action={
                  <button className="text-[12px] text-zinc-500 hover:text-zinc-900 inline-flex items-center gap-1">
                    <I.Sparkle size={11} /> Approfondir
                  </button>
                }
              />
              <div className="grid grid-cols-2 divide-x divide-zinc-100">
                <div className="px-5 py-4">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="size-5 rounded-md bg-emerald-500/10 text-emerald-600 grid place-items-center"><I.Check size={12} /></span>
                    <span className="text-[12px] font-semibold uppercase tracking-wider text-emerald-600">Forces · 3</span>
                  </div>
                  <ul className="space-y-2.5">
                    {[
                      { t: "Jurisprudence favorable récente", d: "Cass. 1re civ. 18-03-2026 sur la réticence dolosive" },
                      { t: "Pièces probantes solides", d: "Note interne du 12 février + correspondance précontractuelle" },
                      { t: "Calendrier maîtrisé", d: "Aucun délai imminent · 35 j avant prescription" },
                    ].map((f, i) => (
                      <li key={i} className="text-[12.5px] text-zinc-700 leading-snug">
                        <p className="font-medium text-zinc-900">{f.t}</p>
                        <p className="text-zinc-500 text-[11.5px] mt-0.5">{f.d}</p>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="px-5 py-4">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="size-5 rounded-md bg-amber-500/10 text-amber-600 grid place-items-center"><I.Alert size={12} /></span>
                    <span className="text-[12px] font-semibold uppercase tracking-wider text-amber-600">Points d'attention · 2</span>
                  </div>
                  <ul className="space-y-2.5">
                    {[
                      { t: "Intention frauduleuse à démontrer", d: "Demande exigeante de la Cour — produire l'historique des échanges" },
                      { t: "Demande reconventionnelle chiffrée", d: "84 000 € en jeu si la nullité échoue" },
                    ].map((f, i) => (
                      <li key={i} className="text-[12.5px] text-zinc-700 leading-snug">
                        <p className="font-medium text-zinc-900">{f.t}</p>
                        <p className="text-zinc-500 text-[11.5px] mt-0.5">{f.d}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader title="Pièces clés" description="Les 5 pièces les plus consultées." action={
                <a className="text-[12px] text-zinc-500 hover:text-zinc-900 inline-flex items-center gap-1">Voir tout <I.ArrowRight size={11}/></a>
              } />
              <div className="divide-y divide-zinc-100">
                {[
                  { name: "Compromis de cession signé.pdf", meta: "PDF · 4 pages · indexé le 14 mai", tag: { tone: "info", icon: I.Bookmark, label: "Pièce 1" } },
                  { name: "Note interne du 12 février.pdf", meta: "PDF · 2 pages · indexé le 14 mai", tag: { tone: "info", icon: I.Bookmark, label: "Pièce 7" } },
                  { name: "Expertise comptable Méridien.xlsx", meta: "Excel · 23 onglets · indexé le 16 mai", tag: { tone: "warning", icon: I.Alert, label: "À valider" } },
                  { name: "Mémoire en défense — Lefèvre.pdf", meta: "PDF · 11 pages · indexé le 14 mai", tag: { tone: "muted", icon: I.FileText, label: "Adverse" } },
                  { name: "Conclusions n°2.docx", meta: "Word · 14 pages · modifié hier", tag: { tone: "success", icon: I.Check, label: "Brouillon" } },
                ].map((d, i) => (
                  <div key={i} className="px-5 py-3 flex items-center gap-3 hover:bg-zinc-50/60 cursor-pointer">
                    <span className="size-8 rounded-md bg-zinc-100 grid place-items-center text-zinc-500 shrink-0">
                      <I.FileText size={14} />
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-zinc-900 truncate">{d.name}</p>
                      <p className="text-[11.5px] text-zinc-500 mt-0.5">{d.meta}</p>
                    </div>
                    <StatusBadge tone={d.tag.tone} icon={d.tag.icon}>{d.tag.label}</StatusBadge>
                    <I.ChevronRight size={14} className="text-zinc-400" />
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Side panel — Parties / Enjeu / Tâches / Calendrier */}
          <div className="space-y-3">
            {/* Parties & juridiction */}
            <Card>
              <CardHeader title="Parties & juridiction" />
              <div className="px-5 py-4 space-y-3.5">
                <PartyRow
                  role="Client"
                  name="Jean Rousseau"
                  meta="Particulier · né en 1962"
                  tone="primary"
                  initials="JR"
                />
                <PartyRow
                  role="Partie adverse"
                  name="Société Lefèvre Holding SAS"
                  meta="RCS Paris 824 117 543"
                  tone="rose"
                  initials="LH"
                />
                <PartyRow
                  role="Avocat adverse"
                  name="Me Antoine Berger"
                  meta="Cabinet Berger & Delcourt"
                  tone="zinc"
                  initials="AB"
                />
                <div className="pt-2 border-t border-zinc-100 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
                  <div>
                    <p className="text-zinc-500">Tribunal</p>
                    <p className="text-zinc-900 font-medium">TGI Paris</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Formation</p>
                    <p className="text-zinc-900 font-medium">1<sup>re</sup> ch. civ.</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">N° de rôle</p>
                    <p className="text-zinc-900 font-mono text-[11.5px]">RG 26/04781</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Magistrat</p>
                    <p className="text-zinc-900 font-medium">Mme Bréhier</p>
                  </div>
                </div>
              </div>
            </Card>

            {/* Enjeu financier */}
            <Card>
              <CardHeader title="Enjeu financier" />
              <div className="px-5 py-4 space-y-3">
                <div>
                  <div className="flex items-baseline justify-between mb-1">
                    <span className="text-[11.5px] text-zinc-500">Demande principale</span>
                    <span className="text-[10.5px] tracking-wider uppercase text-emerald-600">Pour le client</span>
                  </div>
                  <p className="text-[22px] font-semibold tabular-nums text-zinc-900 leading-none">312 000 €</p>
                  <p className="text-[11.5px] text-zinc-500 mt-1">Nullité du compromis + restitution</p>
                </div>
                <div className="pt-3 border-t border-zinc-100">
                  <div className="flex items-baseline justify-between mb-1">
                    <span className="text-[11.5px] text-zinc-500">Demande reconventionnelle</span>
                    <span className="text-[10.5px] tracking-wider uppercase text-amber-600">Risque</span>
                  </div>
                  <p className="text-[18px] font-semibold tabular-nums text-zinc-900 leading-none">84 000 €</p>
                  <p className="text-[11.5px] text-zinc-500 mt-1">Dommages-intérêts adversaire</p>
                </div>
                <div className="pt-3 border-t border-zinc-100 grid grid-cols-2 gap-2 text-[12px]">
                  <div>
                    <p className="text-zinc-500">Honoraires</p>
                    <p className="text-zinc-900 font-medium tabular-nums">12 400 €</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Frais engagés</p>
                    <p className="text-zinc-900 font-medium tabular-nums">2 180 €</p>
                  </div>
                </div>
              </div>
            </Card>

            {/* Tâches du dossier */}
            <Card>
              <CardHeader
                title="Tâches du dossier"
                description="3 ouvertes · 1 en retard"
                action={
                  <button className="size-6 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100">
                    <I.Plus size={12} />
                  </button>
                }
              />
              <div className="divide-y divide-zinc-100">
                {[
                  { done: false, t: "Produire la note interne du 12 février", due: "Hier", late: true },
                  { done: false, t: "Vérifier l'expertise comptable (chiffres)", due: "Demain" },
                  { done: false, t: "Préparer la plaidoirie audience 04/06", due: "Dans 6 j" },
                  { done: true,  t: "Déposer conclusions n°2", due: "20 mai" },
                ].map((task, i) => (
                  <div key={i} className="px-5 py-2.5 flex items-center gap-3">
                    <button className={"size-4 rounded border grid place-items-center shrink-0 " + (
                      task.done
                        ? "bg-zinc-900 border-zinc-900 text-white"
                        : "border-zinc-300 hover:border-zinc-500"
                    )}>
                      {task.done && <I.Check size={10} sw={2.5} />}
                    </button>
                    <span className={"flex-1 text-[12.5px] " + (task.done ? "text-zinc-400 line-through" : "text-zinc-900")}>
                      {task.t}
                    </span>
                    <span className={"text-[11px] tabular-nums shrink-0 " + (
                      task.late ? "text-amber-600 font-medium" : "text-zinc-500"
                    )}>{task.due}</span>
                  </div>
                ))}
              </div>
            </Card>

            {/* Calendrier procédural */}
            <Card>
              <CardHeader title="Calendrier procédural" />
              <div className="px-5 py-4 space-y-3">
                {[
                  { d: "04", m: "juin", l: "Audience · TGI Paris 1re ch.", j: "J-9", tone: "warning" },
                  { d: "12", m: "juin", l: "Dépôt conclusions n°3", j: "J-17", tone: "info" },
                  { d: "30", m: "juin", l: "Délai de prescription", j: "J-35", tone: "muted" },
                ].map((e, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="size-10 rounded-md border border-zinc-200 bg-white text-center grid place-items-center shrink-0">
                      <div className="text-[14px] font-semibold leading-none text-zinc-900 tabular-nums">{e.d}</div>
                      <div className="text-[9.5px] uppercase tracking-wider text-zinc-500 mt-0.5">{e.m}</div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[12.5px] font-medium text-zinc-900 leading-tight">{e.l}</p>
                    </div>
                    <StatusBadge tone={e.tone}>{e.j}</StatusBadge>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      </div>
    </MainShell>
  );
}

// ────────────────────────────────────────────────────────────
// 4. Atelier dossier — Onglet Assistant (focus chat)
// ────────────────────────────────────────────────────────────
function CaseAssistantScreen() {
  return (
    <MainShell activeView="cases" activeCase="rousseau" sidebarCollapsed>
      <CaseDetailHeader activeTab="assistant" />

      {/* No scroll on main — chat layout takes full remaining height */}
      <div className="flex h-[calc(100%-141px)] min-h-0">
        {/* History */}
        <aside className="w-[280px] border-r border-zinc-200 bg-zinc-50/40 flex flex-col shrink-0">
          <div className="p-3 border-b border-zinc-200">
            <button className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-md bg-zinc-900 text-white text-[12.5px] font-medium hover:bg-zinc-800">
              <I.Plus size={12} />
              Nouvelle conversation
            </button>
          </div>
          <div className="flex-1 overflow-auto p-2">
            <div className="px-2 pt-2 pb-1.5 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-500">Aujourd'hui</div>
            {[
              { t: "Mémoire en défense — analyse", time: "14 min", active: true },
              { t: "Réticence dolosive — JP", time: "1 h" },
              { t: "Demande reconv. — chiffrage", time: "5 h" },
            ].map((c, i) => (
              <button key={i} className={"w-full text-left rounded-md px-2 py-2 hover:bg-zinc-100/80 " + (c.active ? "bg-zinc-100" : "")}>
                <p className={"text-[12.5px] truncate " + (c.active ? "font-medium text-zinc-900" : "text-zinc-700")}>{c.t}</p>
                <p className="text-[10.5px] text-zinc-400 mt-0.5">il y a {c.time}</p>
              </button>
            ))}
            <div className="px-2 pt-4 pb-1.5 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-500">Hier</div>
            {["Plan plaidoirie audience 04/06", "Vérifier prescription art. 2224", "Comparer compromis vs PA"].map((t, i) => (
              <button key={i} className="w-full text-left rounded-md px-2 py-2 hover:bg-zinc-100/80">
                <p className="text-[12.5px] truncate text-zinc-700">{t}</p>
              </button>
            ))}
          </div>
        </aside>

        {/* Chat */}
        <section className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 overflow-auto px-8 py-6">
            <div className="max-w-[760px] mx-auto space-y-6">
              {/* Context chip */}
              <div className="inline-flex items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11.5px] text-zinc-600">
                <I.FileText size={12} />
                <span>Contexte : Mémoire en défense.pdf · p. 3 (extrait)</span>
                <button className="text-zinc-400 hover:text-zinc-700"><I.X size={11} /></button>
              </div>

              {/* User */}
              <div className="flex justify-end">
                <div className="max-w-[80%] rounded-xl border border-zinc-200 bg-white px-4 py-3 text-[13.5px] text-zinc-900 leading-relaxed">
                  Sur la sélection : ce moyen de nullité a-t-il des chances d'aboutir au regard de la jurisprudence récente ?
                </div>
              </div>

              {/* Assistant */}
              <div className="space-y-3">
                <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">Alia · réponse</div>
                <div className="text-[14px] leading-relaxed text-zinc-800 space-y-3">
                  <p>
                    La nullité pour réticence dolosive est plausible mais exigeante. Trois conditions cumulatives
                    doivent être établies :
                  </p>
                  <ol className="space-y-2 pl-1">
                    <li className="flex gap-3 pl-1 border-l-2 border-zinc-200">
                      <span className="text-zinc-500 font-mono text-[12px] pt-0.5 pl-3">01</span>
                      <span><strong className="font-medium">Matérialité du silence</strong> sur un élément déterminant — ici, l'existence du protocole antérieur (vos pièces n°4 et n°7).</span>
                    </li>
                    <li className="flex gap-3 pl-1 border-l-2 border-zinc-200">
                      <span className="text-zinc-500 font-mono text-[12px] pt-0.5 pl-3">02</span>
                      <span><strong className="font-medium">Intention frauduleuse</strong>, démontrée depuis <CitationChip>Cass. 1<sup>re</sup> civ. · 18-03-2026 · n°24-21.847</CitationChip>.</span>
                    </li>
                    <li className="flex gap-3 pl-1 border-l-2 border-zinc-200">
                      <span className="text-zinc-500 font-mono text-[12px] pt-0.5 pl-3">03</span>
                      <span><strong className="font-medium">Caractère déterminant</strong> pour votre client, à étayer par les échanges précontractuels.</span>
                    </li>
                  </ol>
                  <p>
                    La motivation adverse est faible sur le point 02. Je suggère de produire la note interne
                    du 12 février citée dans <CitationChip>Pièce n°7 · §4</CitationChip>.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  <ActionChip icon={I.FileText}>Voir pièce n°7</ActionChip>
                  <ActionChip icon={I.Sparkle}>Insérer dans conclusions</ActionChip>
                  <ActionChip icon={I.Download}>Exporter cette analyse</ActionChip>
                </div>
              </div>
            </div>
          </div>

          {/* Input */}
          <div className="border-t border-zinc-200 bg-white px-6 py-3">
            <div className="max-w-[760px] mx-auto">
              <div className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 shadow-sm">
                <div className="text-[14px] text-zinc-400">Posez une question sur ce dossier… (⌘↵ pour envoyer)</div>
                <div className="flex items-center justify-between mt-2.5">
                  <div className="flex items-center gap-1">
                    <button className="size-7 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100" title="Joindre une pièce">
                      <I.Upload size={13} />
                    </button>
                    <button className="size-7 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100" title="Bibliothèque légale">
                      <I.Book size={13} />
                    </button>
                    <span className="text-[11px] text-zinc-400 ml-2 inline-flex items-center gap-1.5">
                      <span className="size-1.5 rounded-full bg-emerald-500" />
                      Local · Gemma 4 26B
                    </span>
                  </div>
                  <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 text-white text-[12px] font-medium hover:bg-zinc-800">
                    Envoyer
                    <I.Send size={11} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </MainShell>
  );
}

function PartyRow({ role, name, meta, tone, initials }) {
  return (
    <div className="flex items-start gap-3">
      <Avatar initials={initials} tone={tone} />
      <div className="flex-1 min-w-0">
        <p className="text-[10.5px] tracking-wider uppercase text-zinc-500 mb-0.5">{role}</p>
        <p className="text-[13.5px] font-medium text-zinc-900 leading-tight truncate">{name}</p>
        <p className="text-[11.5px] text-zinc-500 mt-0.5 truncate">{meta}</p>
      </div>
    </div>
  );
}

function CitationChip({ children }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-zinc-900/[0.06] px-1.5 py-0.5 text-[11.5px] font-mono text-zinc-700 align-baseline">
      <I.Bookmark size={10} />
      {children}
    </span>
  );
}
function ActionChip({ icon: Icon, children }) {
  return (
    <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[11.5px] text-zinc-700 hover:bg-zinc-50">
      <Icon size={11} />
      {children}
    </button>
  );
}

// ────────────────────────────────────────────────────────────
// 5. Atelier dossier — Onglet Pièces (table)
// ────────────────────────────────────────────────────────────
function CasePiecesScreen() {
  const docs = [
    { name: "Mémoire en défense — Lefèvre", type: "PDF", pages: 11, status: { tone: "muted", icon: I.FileText, label: "Adverse" }, date: "14 mai" },
    { name: "Assignation 12-03",            type: "PDF", pages: 7,  status: { tone: "info", icon: I.Bookmark, label: "Procédure" }, date: "12 mars" },
    { name: "Conclusions n°2",              type: "DOCX",pages: 14, status: { tone: "success", icon: I.Check, label: "Validé" }, date: "hier" },
    { name: "Compromis de cession signé",   type: "PDF", pages: 4,  status: { tone: "info", icon: I.Bookmark, label: "Pièce 1" }, date: "14 mai" },
    { name: "Expertise comptable Méridien", type: "XLSX",pages: 23, status: { tone: "warning", icon: I.Alert, label: "À valider" }, date: "16 mai" },
    { name: "Note interne 12-02",           type: "PDF", pages: 2,  status: { tone: "info", icon: I.Bookmark, label: "Pièce 7" }, date: "14 mai" },
    { name: "Correspondance Lefèvre",       type: "EML", pages: "47 fils", status: { tone: "warning", icon: I.Alert, label: "À valider" }, date: "14 mai" },
    { name: "Cass. 1re civ. 18-03-2026",    type: "PDF", pages: 6,  status: { tone: "info", icon: I.Gavel, label: "Jurisprudence" }, date: "20 mai" },
    { name: "CA Paris 14-02-2025",          type: "PDF", pages: 9,  status: { tone: "info", icon: I.Gavel, label: "Jurisprudence" }, date: "20 mai" },
  ];
  return (
    <MainShell activeView="cases" activeCase="rousseau" sidebarCollapsed>
      <CaseDetailHeader activeTab="pieces" />

      <div className="px-6 py-6 max-w-[1200px] mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-0.5 rounded-md bg-zinc-100 p-0.5">
            {["Toutes (47)", "Pièces produites (12)", "Procédure (8)", "Jurisprudence (15)", "Brouillons (4)"].map((t, i) => (
              <button key={i}
                className={"h-8 px-3 inline-flex items-center text-[12.5px] rounded " + (
                  i === 0 ? "bg-white text-zinc-900 font-medium shadow-sm" : "text-zinc-600 hover:text-zinc-900"
                )}>{t}</button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative w-64">
              <I.Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                placeholder="Rechercher dans les pièces…"
                className="w-full h-9 pl-8 pr-3 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/15"
              />
            </div>
            <button className="h-9 px-3 inline-flex items-center gap-2 rounded-md bg-zinc-900 text-white text-[13px] font-medium hover:bg-zinc-800">
              <I.Upload size={13} />
              Importer
            </button>
          </div>
        </div>

        <Card className="p-0 overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-zinc-50/60 border-b border-zinc-200">
              <tr className="text-left text-[11.5px] font-medium text-zinc-500 uppercase tracking-wider">
                <th className="px-4 py-2.5 w-[40px]"><input type="checkbox" className="rounded" /></th>
                <th className="py-2.5">Document</th>
                <th className="py-2.5">Type</th>
                <th className="py-2.5 text-right pr-4">Volume</th>
                <th className="py-2.5">Catégorie</th>
                <th className="py-2.5">Indexé</th>
                <th className="py-2.5 w-[40px]"></th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d, i) => (
                <tr key={i} className="border-b border-zinc-100 last:border-b-0 hover:bg-zinc-50/60 cursor-pointer">
                  <td className="px-4 py-3"><input type="checkbox" className="rounded" /></td>
                  <td className="py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="size-8 rounded-md bg-zinc-100 grid place-items-center text-zinc-500 shrink-0"><I.FileText size={14} /></span>
                      <span className="font-medium text-zinc-900 truncate">{d.name}</span>
                    </div>
                  </td>
                  <td className="py-3"><code className="font-mono text-[10.5px] text-zinc-600 bg-zinc-100 px-1.5 py-0.5 rounded">{d.type}</code></td>
                  <td className="py-3 pr-4 text-right tabular-nums text-zinc-700">{d.pages}</td>
                  <td className="py-3"><StatusBadge tone={d.status.tone} icon={d.status.icon}>{d.status.label}</StatusBadge></td>
                  <td className="py-3 text-zinc-500 text-[12.5px]">{d.date}</td>
                  <td className="py-3 pr-4">
                    <button className="size-7 grid place-items-center rounded-md hover:bg-zinc-100 text-zinc-500">
                      <I.More size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </MainShell>
  );
}

// ────────────────────────────────────────────────────────────
// 6. Atelier — Lecteur de document (avec annotations & notes)
// ────────────────────────────────────────────────────────────
function DocumentReaderScreen() {
  return (
    <MainShell activeView="cases" activeCase="rousseau" sidebarCollapsed>
      <CaseDetailHeader activeTab="pieces" />

      <div className="flex h-[calc(100%-141px)] min-h-0 bg-zinc-50/40">
        {/* Slim left rail — context list of pieces */}
        <aside className="w-[240px] border-r border-zinc-200 bg-white flex flex-col shrink-0">
          <div className="px-3 py-3 border-b border-zinc-100 flex items-center justify-between">
            <div className="text-[11px] font-semibold tracking-wider uppercase text-zinc-500">Pièces · 47</div>
            <button className="size-6 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100"><I.Search size={12} /></button>
          </div>
          <div className="flex-1 overflow-auto p-2">
            <div className="px-1.5 pt-1 pb-1 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-400">Procédure</div>
            <RailDoc name="Mémoire en défense.pdf" pages={11} active />
            <RailDoc name="Assignation 12-03.pdf" pages={7} />
            <RailDoc name="Conclusions n°2.docx" pages={14} dirty />

            <div className="px-1.5 pt-3 pb-1 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-400">Pièces produites</div>
            <RailDoc name="Compromis signé.pdf" pages={4} />
            <RailDoc name="Note interne 12-02.pdf" pages={2} />
            <RailDoc name="Expertise comptable.xlsx" pages="23 onglets" warn />

            <div className="px-1.5 pt-3 pb-1 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-400">Jurisprudence</div>
            <RailDoc name="Cass. 1re civ. 18-03-2026" pages={6} />
            <RailDoc name="CA Paris 14-02-2025" pages={9} />
          </div>
        </aside>

        {/* Document viewport */}
        <section className="flex-1 flex flex-col min-w-0">
          {/* Reader toolbar */}
          <div className="h-12 border-b border-zinc-200 bg-white px-3 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-1">
              <button className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-zinc-700 hover:bg-zinc-100 text-[12.5px]">
                <I.ChevronRight size={12} className="rotate-180" />
                Retour
              </button>
              <span className="w-px h-5 bg-zinc-200 mx-1" />
              <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100" title="Page précédente">
                <I.ChevronRight size={14} className="rotate-180" />
              </button>
              <div className="h-7 px-2 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12px] text-zinc-700 tabular-nums">
                <span>3</span><span className="text-zinc-400">/ 11</span>
              </div>
              <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100" title="Page suivante">
                <I.ChevronRight size={14} />
              </button>
              <span className="w-px h-5 bg-zinc-200 mx-1" />
              <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100" title="Zoom −">
                <span className="text-[14px] leading-none">−</span>
              </button>
              <span className="text-[11.5px] text-zinc-500 tabular-nums w-10 text-center">110 %</span>
              <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100" title="Zoom +">
                <span className="text-[14px] leading-none">+</span>
              </button>
            </div>

            <div className="flex items-center gap-1">
              <ToolBtn icon={I.Search} label="Rechercher" />
              <ToolBtn icon={I.Pencil} label="Surligner" active />
              <ToolBtn icon={I.FileText} label="Note" />
              <ToolBtn icon={I.Sparkle} label="Alia" />
              <span className="w-px h-5 bg-zinc-200 mx-1" />
              <button className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
                <I.Download size={12} />
                Exporter
              </button>
              <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100">
                <I.More size={14} />
              </button>
            </div>
          </div>

          {/* Document content */}
          <div className="flex-1 overflow-auto px-8 py-8 relative">
            <div className="max-w-[720px] mx-auto">
              {/* Page card */}
              <div className="bg-white rounded-md border border-zinc-200 shadow-sm">
                <div className="px-12 py-10">
                  <div className="text-[10.5px] tracking-widest uppercase text-zinc-400 mb-1">Page 3 / 11</div>
                  <h1 className="text-[18px] font-semibold text-zinc-900 mb-6 tracking-tight">
                    Mémoire en défense — partie Lefèvre
                  </h1>

                  <h2 className="text-[14.5px] font-semibold text-zinc-900 mt-6 mb-3">
                    I. — Sur la nullité du compromis pour vice du consentement
                  </h2>
                  <p className="text-[14px] leading-[1.75] text-zinc-800 mb-3" style={{ textAlign: "justify" }}>
                    Aux termes des articles 1130 et suivants du Code civil, le dol est constitué par les manœuvres,
                    mensonges ou réticences d'une partie sans lesquels son cocontractant n'aurait pas conclu, ou
                    aurait contracté à des conditions substantiellement différentes.
                  </p>

                  {/* Highlighted paragraph (amber) with note marker */}
                  <p className="text-[14px] leading-[1.75] text-zinc-800 mb-3" style={{ textAlign: "justify" }}>
                    En l'espèce,{" "}
                    <span className="relative bg-amber-100 px-0.5">
                      la société Lefèvre a sciemment dissimulé l'existence d'un protocole d'accord antérieur
                      <button className="absolute -right-9 -top-1 size-7 rounded-full bg-amber-500 text-white text-[10px] font-semibold grid place-items-center shadow-sm hover:bg-amber-600">
                        N2
                      </button>
                    </span>
                    {" "}conclu avec un tiers, lequel emportait des effets directs sur la valorisation des actifs
                    cédés. Cette réticence dolosive, dont la matérialité ressort des pièces n°4 et n°7, a déterminé
                    le consentement de M. Rousseau.
                  </p>

                  {/* Selection — green */}
                  <p className="text-[14px] leading-[1.75] text-zinc-800 mb-3" style={{ textAlign: "justify" }}>
                    <span className="bg-emerald-100 ring-1 ring-emerald-300 ring-inset px-0.5">
                      La jurisprudence constante de la Cour de cassation, et notamment l'arrêt de la première
                      chambre civile du 18 mars 2026 (n° 24-21.847)
                    </span>
                    , rappelle que le silence sur un élément déterminant suffit à caractériser le dol lorsqu'il
                    est démontré que la partie taisante en connaissait le caractère décisif pour son
                    cocontractant.
                  </p>

                  <h2 className="text-[14.5px] font-semibold text-zinc-900 mt-6 mb-3">
                    II. — Sur la prescription quinquennale invoquée à titre subsidiaire
                  </h2>
                  <p className="text-[14px] leading-[1.75] text-zinc-500" style={{ textAlign: "justify" }}>
                    La partie adverse soutient à titre subsidiaire que l'action serait prescrite en application
                    de l'article 2224 du Code civil. Toutefois, le point de départ de la prescription doit être
                    apprécié au regard de la connaissance effective des faits dolosifs par M. Rousseau…
                  </p>
                </div>
              </div>

              {/* Floating selection toolbar */}
              <div className="absolute top-[315px] left-1/2 -translate-x-12 shadow-lg rounded-full bg-zinc-900 text-white px-1.5 py-1 inline-flex items-center gap-0.5">
                <button className="size-7 grid place-items-center rounded-full hover:bg-zinc-700" title="Surligner jaune"><span className="size-3.5 rounded-full bg-amber-300"/></button>
                <button className="size-7 grid place-items-center rounded-full hover:bg-zinc-700" title="Surligner vert"><span className="size-3.5 rounded-full bg-emerald-400"/></button>
                <button className="size-7 grid place-items-center rounded-full hover:bg-zinc-700" title="Surligner bleu"><span className="size-3.5 rounded-full bg-blue-400"/></button>
                <span className="w-px h-4 bg-zinc-700 mx-1" />
                <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-full hover:bg-zinc-700 text-[11.5px]">
                  <I.FileText size={11} /> Ajouter une note
                </button>
                <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-full bg-zinc-700 text-white text-[11.5px] hover:bg-zinc-600">
                  <I.Sparkle size={11} /> Demander à Alia
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Annotations panel */}
        <aside className="w-[340px] border-l border-zinc-200 bg-white flex flex-col shrink-0">
          <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <h3 className="text-[13.5px] font-semibold text-zinc-900">Notes & annotations</h3>
              <span className="text-[11px] text-zinc-500 tabular-nums">4</span>
            </div>
            <div className="inline-flex items-center gap-0.5 rounded-md bg-zinc-100 p-0.5">
              <button className="h-6 px-2 rounded text-[11px] bg-white text-zinc-900 font-medium shadow-sm">Toutes</button>
              <button className="h-6 px-2 rounded text-[11px] text-zinc-600">Mes notes</button>
              <button className="h-6 px-2 rounded text-[11px] text-zinc-600">Alia</button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-3 space-y-3">
            <NoteCard
              author="Hélène V."
              tone="amber" tag="N2"
              page={3}
              quote="la société Lefèvre a sciemment dissimulé l'existence d'un protocole d'accord antérieur"
              note="Bien étayer ce point — produire la note interne du 12 février (pièce n°7). Sans elle on perd l'intention frauduleuse."
              time="il y a 18 min"
              replies={1}
            />

            <NoteCard
              author="Alia"
              tone="zinc" alia
              page={3}
              quote="La jurisprudence constante de la Cour de cassation…"
              note="Arrêt cité disponible : Cass. 1re civ. 18-03-2026 · n°24-21.847. Trois conditions à démontrer (matérialité, intention, caractère déterminant)."
              time="il y a 1 h"
            />

            <NoteCard
              author="Marin (associé)"
              tone="blue" tag="N1"
              page={1}
              quote="Mémoire en défense — partie Lefèvre"
              note="Plaidoirie : démarrer par la dimension factuelle plutôt que la qualification juridique."
              time="hier · 17:42"
              replies={2}
            />

            <NoteCard
              author="Hélène V."
              tone="emerald" tag="·"
              page={5}
              quote="…le calcul de la valorisation reposait sur des données comptables transmises…"
              note="Vérifier le rapport d'expertise — chiffres incohérents avec le compromis."
              time="hier · 16:10"
            />
          </div>

          {/* Compose */}
          <div className="border-t border-zinc-200 p-3 shrink-0">
            <div className="rounded-md border border-zinc-200 bg-white px-2.5 py-2">
              <div className="text-[12.5px] text-zinc-400">Nouvelle note sur ce document…</div>
              <div className="flex items-center justify-between mt-2">
                <div className="flex items-center gap-0.5">
                  <button className="size-6 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100"><span className="size-3 rounded-full bg-amber-300"/></button>
                  <button className="size-6 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100"><span className="size-3 rounded-full bg-emerald-400"/></button>
                  <button className="size-6 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100"><span className="size-3 rounded-full bg-blue-400"/></button>
                  <span className="w-px h-4 bg-zinc-200 mx-1" />
                  <button className="size-6 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100" title="Mentionner"><span className="text-[12px] font-medium">@</span></button>
                </div>
                <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 text-white text-[11.5px] font-medium hover:bg-zinc-800">
                  Enregistrer
                </button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </MainShell>
  );
}

function RailDoc({ name, pages, active, warn, dirty }) {
  return (
    <button className={"w-full px-2 py-1.5 flex items-center gap-2 rounded-md text-left " + (
      active ? "bg-zinc-900/[0.06] text-zinc-900 font-medium" : "text-zinc-700 hover:bg-zinc-100/60"
    )}>
      <span className={"size-6 rounded-md grid place-items-center shrink-0 " + (
        active ? "bg-zinc-900 text-white" :
        warn ? "bg-amber-50 text-amber-600" :
        "bg-zinc-100 text-zinc-500"
      )}>
        <I.FileText size={12} />
      </span>
      <span className="flex-1 min-w-0 text-[12.5px] truncate">{name}</span>
      {dirty
        ? <span className="size-1.5 rounded-full bg-amber-500 shrink-0" />
        : <span className="text-[10.5px] text-zinc-400 tabular-nums shrink-0">{typeof pages === "number" ? `p.${pages}` : pages}</span>}
    </button>
  );
}

function ToolBtn({ icon: Icon, label, active }) {
  return (
    <button title={label} className={"size-8 grid place-items-center rounded-md " + (
      active ? "bg-zinc-900 text-white" : "text-zinc-500 hover:bg-zinc-100"
    )}>
      <Icon size={14} />
    </button>
  );
}

function NoteCard({ author, tone, tag, page, quote, note, time, replies, alia }) {
  const toneRing = { amber: "ring-amber-300 bg-amber-50", emerald: "ring-emerald-300 bg-emerald-50", blue: "ring-blue-300 bg-blue-50", zinc: "ring-zinc-300 bg-zinc-50" };
  const avatarTone = { amber: "bg-amber-500/15 text-amber-700", emerald: "bg-emerald-500/15 text-emerald-700", blue: "bg-blue-500/15 text-blue-700", zinc: "bg-zinc-900 text-white" };
  const initials = author.split(/[\s.]+/).map(s => s[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="rounded-md border border-zinc-200 bg-white p-3">
      <div className="flex items-center gap-2 mb-2">
        <span className={"size-6 rounded-full grid place-items-center text-[10.5px] font-semibold shrink-0 " + avatarTone[tone]}>
          {alia ? <I.Sparkle size={11} /> : initials}
        </span>
        <span className="text-[12.5px] font-medium text-zinc-900">{author}</span>
        <span className="text-[11px] text-zinc-400">·</span>
        <span className="text-[11px] text-zinc-500">p. {page}</span>
        <span className="text-[11px] text-zinc-400 ml-auto">{time}</span>
      </div>
      <div className={"text-[12px] italic text-zinc-700 leading-snug rounded-sm ring-1 ring-inset px-2 py-1.5 mb-2 " + toneRing[tone]}>
        « {quote} »
      </div>
      <p className="text-[13px] text-zinc-800 leading-relaxed">{note}</p>
      {replies != null && (
        <div className="mt-2.5 pt-2 border-t border-zinc-100 flex items-center justify-between">
          <button className="text-[11.5px] text-zinc-500 hover:text-zinc-900 inline-flex items-center gap-1">
            <I.ChevronDown size={11} />
            {replies} réponse{replies > 1 ? "s" : ""}
          </button>
          <button className="text-[11.5px] text-zinc-500 hover:text-zinc-900">Répondre</button>
        </div>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// 7. Bibliothèque légale — lecture focus
// ────────────────────────────────────────────────────────────
function LibraryScreen() {
  return (
    <MainShell
      activeView="library"
      breadcrumb={
        <>
          <span className="hover:text-zinc-900 cursor-pointer">Code civil</span>
          <I.ChevronRight size={11} />
          <span className="hover:text-zinc-900 cursor-pointer">Livre III</span>
          <I.ChevronRight size={11} />
          <span className="hover:text-zinc-900 cursor-pointer">Titre III</span>
          <I.ChevronRight size={11} />
          <span className="text-zinc-900">Article 1130</span>
        </>
      }
    >
      <div className="flex h-full min-h-0 bg-white">
        {/* TOC rail */}
        <aside className="w-[280px] border-r border-zinc-200 bg-zinc-50/40 flex flex-col shrink-0">
          <div className="p-3 border-b border-zinc-100">
            <div className="relative">
              <I.Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                placeholder="Rechercher article, arrêt…"
                className="w-full h-9 pl-8 pr-3 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/15"
              />
            </div>
          </div>
          <div className="flex-1 overflow-auto p-2">
            <div className="px-2 pt-2 pb-1.5 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-500">Code civil</div>

            <TocBranch label="Livre I — Des personnes" />
            <TocBranch label="Livre II — Des biens" />
            <TocBranch label="Livre III — Des manières d'acquérir la propriété" expanded>
              <TocBranch label="Titre I — Des successions" depth={1} />
              <TocBranch label="Titre III — Des sources d'obligations" depth={1} expanded>
                <TocBranch label="Sous-titre I — Le contrat" depth={2} expanded>
                  <TocBranch label="Chapitre I — Dispositions liminaires" depth={3} />
                  <TocBranch label="Chapitre II — La formation du contrat" depth={3} expanded>
                    <TocBranch label="Section 2 — La validité du contrat" depth={4} expanded>
                      <TocLeaf ref_="art. 1128" label="Conditions essentielles" />
                      <TocLeaf ref_="art. 1129" label="Capacité de contracter" />
                      <TocLeaf ref_="art. 1130" label="Vice du consentement" active />
                      <TocLeaf ref_="art. 1131" label="Sanction du vice" />
                      <TocLeaf ref_="art. 1132" label="Erreur" />
                      <TocLeaf ref_="art. 1133" label="Sur les qualités essentielles" />
                    </TocBranch>
                  </TocBranch>
                </TocBranch>
              </TocBranch>
            </TocBranch>
            <TocBranch label="Livre IV — Des sûretés" />
          </div>
          <div className="border-t border-zinc-200 px-3 py-2.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              À jour · 20 mai 2026
            </span>
            <button className="text-[11.5px] text-zinc-500 hover:text-zinc-900">Gérer les packs</button>
          </div>
        </aside>

        {/* Reader */}
        <section className="flex-1 overflow-auto">
          {/* Article header */}
          <div className="max-w-[680px] mx-auto px-10 pt-12 pb-16">
            <div className="text-[11px] font-medium tracking-[0.18em] uppercase text-zinc-500 mb-3">
              Code civil · Article 1130
            </div>
            <h1 className="text-[32px] font-semibold tracking-tight text-zinc-900 leading-tight mb-3">
              Vice du consentement
            </h1>
            <div className="flex items-center gap-3 text-[12.5px] text-zinc-500 mb-10 pb-6 border-b border-zinc-100">
              <StatusBadge tone="success" icon={I.Check}>En vigueur</StatusBadge>
              <span>Modifié par Ord. n°2016-131 du 10 février 2016, art. 2.</span>
            </div>

            {/* Article body — large readable type */}
            <article className="space-y-5 text-[16px] leading-[1.75] text-zinc-900">
              <p>
                L'erreur, le dol et la violence vicient le consentement lorsqu'ils sont de telle nature que,
                sans eux, l'une des parties n'aurait pas contracté ou aurait contracté à des conditions
                substantiellement différentes.
              </p>
              <p>
                Leur caractère déterminant s'apprécie eu égard aux personnes et aux circonstances dans
                lesquelles le consentement a été donné.
              </p>
            </article>

            {/* Inline tools */}
            <div className="mt-10 flex items-center gap-2">
              <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
                <I.Bookmark size={12} /> Mettre en favori
              </button>
              <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
                <I.Sparkle size={12} /> Demander à Alia
              </button>
              <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
                <I.FileText size={12} /> Insérer dans Rousseau c. Lefèvre
              </button>
            </div>

            {/* Voir aussi — jurisprudence */}
            <section className="mt-14">
              <div className="text-[11px] font-medium tracking-[0.18em] uppercase text-zinc-500 mb-4">
                Jurisprudence rattachée · 3
              </div>
              <div className="space-y-3">
                <CaseLink
                  ref_="Cass. 1re civ. · 18 mars 2026"
                  num="n° 24-21.847"
                  title="Réticence dolosive — démonstration de l'intention"
                  excerpt="Le silence sur un élément déterminant suffit à caractériser le dol lorsqu'il est démontré que la partie taisante en connaissait le caractère décisif pour son cocontractant."
                />
                <CaseLink
                  ref_="Cass. com. · 12 novembre 2024"
                  num="n° 22-19.221"
                  title="Erreur sur la substance — actifs cédés"
                  excerpt="Caractère déterminant de la valorisation des actifs lors d'une cession de titres ; précisions sur la charge de la preuve incombant à l'acquéreur."
                />
                <CaseLink
                  ref_="CA Paris · 14 février 2025"
                  num="RG 23/04122"
                  title="Conditions substantiellement différentes"
                  excerpt="Caractérisation de la condition « substantiellement différente » au sens de l'article 1130 alinéa 1er."
                />
              </div>
            </section>

            {/* Voir aussi — articles liés */}
            <section className="mt-12">
              <div className="text-[11px] font-medium tracking-[0.18em] uppercase text-zinc-500 mb-4">
                Articles liés
              </div>
              <div className="space-y-1">
                {[
                  { r: "art. 1131", t: "Sanction du vice du consentement" },
                  { r: "art. 1132", t: "L'erreur de droit ou de fait" },
                  { r: "art. 1137", t: "Le dol" },
                  { r: "art. 1140", t: "La violence" },
                ].map((a) => (
                  <button key={a.r} className="w-full px-3 py-2 flex items-center gap-3 rounded-md hover:bg-zinc-50 text-left">
                    <span className="text-[12.5px] font-medium text-zinc-900">C. civ. {a.r}</span>
                    <span className="text-[12.5px] text-zinc-500 flex-1 truncate">{a.t}</span>
                    <I.ArrowRight size={12} className="text-zinc-400" />
                  </button>
                ))}
              </div>
            </section>
          </div>
        </section>
      </div>
    </MainShell>
  );
}

function TocBranch({ label, depth = 0, expanded, children }) {
  return (
    <div>
      <button className="w-full h-7 px-1.5 flex items-center gap-1.5 rounded text-[12px] text-zinc-700 hover:bg-zinc-100/60 text-left"
              style={{ paddingLeft: 6 + depth * 12 }}>
        <I.ChevronRight size={10} className={"text-zinc-400 shrink-0 " + (expanded ? "rotate-90" : "")} />
        <span className="truncate">{label}</span>
      </button>
      {expanded && children}
    </div>
  );
}

function TocLeaf({ ref_, label, active }) {
  return (
    <button className={"w-full h-7 pl-[60px] pr-2 flex items-center gap-2 rounded text-[12px] text-left " + (
      active ? "bg-zinc-900/[0.06] text-zinc-900 font-medium border-l-2 border-zinc-900 -ml-px" : "text-zinc-600 hover:bg-zinc-100/60"
    )}>
      <span className={"font-mono text-[10.5px] shrink-0 " + (active ? "text-zinc-900" : "text-zinc-400")}>{ref_}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

function CaseLink({ ref_, num, title, excerpt }) {
  return (
    <button className="w-full text-left rounded-lg border border-zinc-200 bg-white px-4 py-3 hover:bg-zinc-50/60 hover:border-zinc-300 transition-colors">
      <div className="flex items-center gap-2 mb-1">
        <I.Gavel size={11} className="text-zinc-500" />
        <span className="text-[12px] font-medium text-zinc-900">{ref_}</span>
        <span className="text-[11.5px] text-zinc-500">·</span>
        <code className="text-[11px] text-zinc-500 font-mono">{num}</code>
      </div>
      <p className="text-[13.5px] text-zinc-900 font-medium mb-1">{title}</p>
      <p className="text-[12.5px] text-zinc-500 leading-snug line-clamp-2">{excerpt}</p>
    </button>
  );
}

// ────────────────────────────────────────────────────────────
// 9. Messages — boîte mail liée aux dossiers
// ────────────────────────────────────────────────────────────
const MAIL_FOLDERS = [
  { id: "inbox",    label: "Boîte de réception", icon: I.Inbox,    count: 12, active: true },
  { id: "important",label: "Important",          icon: I.Bookmark, count: 3 },
  { id: "sent",     label: "Envoyés",            icon: I.Send,     count: 0 },
  { id: "drafts",   label: "Brouillons",         icon: I.FileText, count: 2 },
  { id: "archive",  label: "Archive",            icon: I.Archive,  count: 0 },
];
const MAIL_LABELS = [
  { id: "rousseau", label: "Rousseau c. Lefèvre", ref: "DOSS-4521", dotClass: "bg-rose-500" },
  { id: "meridien", label: "SAS Méridien",       ref: "DOSS-4519", dotClass: "bg-blue-500" },
  { id: "tessier",  label: "Mme Tessier",         ref: "DOSS-4514", dotClass: "bg-amber-500" },
  { id: "urssaf",   label: "URSSAF",              ref: "DOSS-4502", dotClass: "bg-emerald-500" },
];

const MAIL_THREADS = [
  {
    id: "1",
    from: "Me Antoine Berger",
    initials: "AB",
    tone: "rose",
    subject: "RE : Mémoire en défense — pièces complémentaires",
    preview: "Maître, je vous confirme bien réception de votre courrier du 22 mai. Veuillez trouver ci-joint les pièces complémentaires…",
    date: "10:14",
    unread: true,
    pj: 3,
    linked: { case_: "Rousseau c. Lefèvre", ref: "DOSS-4521" },
    active: true,
  },
  {
    id: "2",
    from: "Jean Rousseau",
    initials: "JR",
    tone: "primary",
    subject: "Question avant audience du 4 juin",
    preview: "Bonjour Maître, suite à notre échange téléphonique, je voulais m'assurer que les pièces que j'ai transmises sont bien suffisantes pour…",
    date: "09:42",
    unread: true,
    linked: { case_: "Rousseau c. Lefèvre", ref: "DOSS-4521" },
  },
  {
    id: "3",
    from: "Greffe TGI Paris · 1re ch.",
    initials: "TG",
    tone: "zinc",
    subject: "Convocation — Audience du 4 juin 2026 à 14h00",
    preview: "Madame, Maître, conformément à votre demande, l'audience est confirmée pour le 4 juin 2026 à 14 heures, salle Lemaire…",
    date: "Hier",
    pj: 1,
    linked: { case_: "Rousseau c. Lefèvre", ref: "DOSS-4521" },
  },
  {
    id: "4",
    from: "Sophie Marin",
    initials: "SM",
    tone: "blue",
    subject: "SAS Méridien — projet de pacte d'associés v3",
    preview: "Hélène, voici la v3 du pacte intégrant les commentaires de la due dil. J'ai laissé en commentaires les points où je doute encore…",
    date: "Hier",
    pj: 2,
    linked: { case_: "SAS Méridien", ref: "DOSS-4519" },
  },
  {
    id: "5",
    from: "Newsletter Dalloz",
    initials: "DA",
    tone: "zinc",
    subject: "Hebdo du droit civil — semaine du 19 mai 2026",
    preview: "Cette semaine : nouvel arrêt de la 1re ch. civ. sur la réticence dolosive, panorama de la jurisprudence du Conseil d'État sur…",
    date: "Hier",
  },
  {
    id: "6",
    from: "Florence Tessier",
    initials: "FT",
    tone: "amber",
    subject: "RE : Convention de divorce — relecture",
    preview: "Maître Vasseur, j'ai relu attentivement la convention. Tout me convient à l'exception du point 4.2 concernant la résidence des enfants…",
    date: "24 mai",
    linked: { case_: "Mme Tessier — Divorce", ref: "DOSS-4514" },
  },
  {
    id: "7",
    from: "URSSAF Île-de-France",
    initials: "UR",
    tone: "emerald",
    subject: "Demande de communication de pièces — contrôle 2024",
    preview: "Maître, dans le cadre du contrôle référencé en objet, nous vous demandons de bien vouloir nous communiquer les éléments suivants…",
    date: "23 mai",
    pj: 1,
    linked: { case_: "URSSAF — Contrôle", ref: "DOSS-4502" },
  },
  {
    id: "8",
    from: "Me Claire Delcourt",
    initials: "CD",
    tone: "primary",
    subject: "Confraternel — déjeuner mardi prochain ?",
    preview: "Chère consœur, comme convenu hier au téléphone, je propose qu'on déjeune mardi 2 juin pour échanger sur le dossier que nous évoquions…",
    date: "23 mai",
  },
];

function MessagesScreen() {
  return (
    <MainShell activeView="inbound" sidebarCollapsed>
      <div className="flex h-full min-h-0 bg-white">
        {/* Mail folders */}
        <aside className="w-[220px] border-r border-zinc-200 bg-zinc-50/40 flex flex-col shrink-0">
          <div className="p-3 pb-2">
            <button className="w-full h-9 inline-flex items-center justify-center gap-2 rounded-md bg-zinc-900 text-white text-[13px] font-medium hover:bg-zinc-800">
              <I.Pencil size={13} />
              Nouveau message
            </button>
          </div>
          <div className="px-2 flex-1 overflow-auto">
            <nav className="flex flex-col gap-0.5 pt-2">
              {MAIL_FOLDERS.map((f) => {
                const Icon = f.icon;
                return (
                  <button key={f.id}
                    className={"h-8 px-2 inline-flex items-center gap-2.5 rounded-md text-[13px] " + (
                      f.active ? "bg-zinc-900/[0.07] text-zinc-900 font-medium" : "text-zinc-600 hover:bg-zinc-900/[0.04]"
                    )}>
                    <Icon size={14} />
                    <span className="flex-1 text-left">{f.label}</span>
                    {f.count > 0 && (
                      <span className={"text-[11px] tabular-nums " + (f.active ? "text-zinc-700 font-medium" : "text-zinc-400")}>{f.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="px-2 pt-5 pb-1.5 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-500">Dossiers liés</div>
            <nav className="flex flex-col gap-0.5">
              {MAIL_LABELS.map((l) => (
                <button key={l.id}
                  className="h-7 px-2 inline-flex items-center gap-2 rounded-md text-[12.5px] text-zinc-600 hover:bg-zinc-900/[0.04]">
                  <span className={"size-2 rounded-sm shrink-0 " + l.dotClass} />
                  <span className="flex-1 text-left truncate">{l.label}</span>
                </button>
              ))}
            </nav>
            <div className="px-2 pt-5 pb-1.5 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-500">Comptes</div>
            <div className="px-2 py-1.5 flex items-center gap-2 text-[11.5px] text-zinc-500">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span className="truncate">helene.vasseur@vasseur-marin.fr</span>
            </div>
          </div>
        </aside>

        {/* Thread list */}
        <section className="w-[380px] border-r border-zinc-200 flex flex-col shrink-0 min-h-0">
          <div className="h-12 px-3 border-b border-zinc-200 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[14px] font-semibold text-zinc-900">Boîte de réception</h2>
              <span className="text-[12px] text-zinc-500 tabular-nums">12</span>
            </div>
            <div className="flex items-center gap-1">
              <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100"><I.Search size={14} /></button>
              <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100"><I.Filter size={14} /></button>
              <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100"><I.More size={14} /></button>
            </div>
          </div>
          <div className="flex-1 overflow-auto">
            {MAIL_THREADS.map((t) => (
              <button key={t.id} className={"w-full text-left px-3 py-3 border-b border-zinc-100 hover:bg-zinc-50/60 " + (
                t.active ? "bg-zinc-100/70" : ""
              )}>
                <div className="flex items-center gap-2 mb-1.5">
                  {t.unread && <span className="size-1.5 rounded-full bg-zinc-900 shrink-0" />}
                  <span className={"text-[12.5px] " + (t.unread ? "text-zinc-900 font-semibold" : "text-zinc-700") + " truncate"}>{t.from}</span>
                  {t.pj && (
                    <I.FileText size={11} className="text-zinc-400 shrink-0" />
                  )}
                  <span className="ml-auto text-[11px] text-zinc-500 tabular-nums shrink-0">{t.date}</span>
                </div>
                <p className={"text-[13px] mb-1 leading-snug " + (t.unread ? "font-medium text-zinc-900" : "text-zinc-700")}>{t.subject}</p>
                <p className="text-[12px] text-zinc-500 leading-snug line-clamp-1">{t.preview}</p>
                {t.linked && (
                  <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    <I.FileText size={10} />
                    <span>{t.linked.case_}</span>
                    <code className="font-mono text-[10px] text-emerald-600 opacity-80">· {t.linked.ref}</code>
                  </div>
                )}
              </button>
            ))}
          </div>
        </section>

        {/* Conversation */}
        <section className="flex-1 flex flex-col min-w-0">
          {/* Header */}
          <div className="px-6 py-4 border-b border-zinc-200 shrink-0">
            <div className="flex items-start justify-between gap-4 mb-3">
              <div className="min-w-0">
                <h1 className="text-[17px] font-semibold text-zinc-900 leading-tight">RE : Mémoire en défense — pièces complémentaires</h1>
                <div className="flex items-center gap-2 mt-1.5 text-[12px] text-zinc-500">
                  <span>4 messages</span>
                  <span>·</span>
                  <span>Me A. Berger, J. Rousseau, vous</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-[12px] text-emerald-700 font-medium">
                  <I.FileText size={11} />
                  Rousseau c. Lefèvre
                  <I.ChevronDown size={10} />
                </button>
                <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100"><I.Archive size={14} /></button>
                <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100"><I.Sparkle size={14} /></button>
                <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100"><I.More size={14} /></button>
              </div>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-auto px-6 py-4">
            <div className="max-w-[680px] mx-auto space-y-3">
              {/* Collapsed earlier messages */}
              <CollapsedMail from="Me A. Berger" subject="Mémoire en défense — pièces complémentaires" preview="Maître, je vous prie de bien vouloir trouver ci-joint…" date="22 mai · 14:10" />
              <CollapsedMail from="Vous" preview="Maître, je vous remercie. Je relève toutefois que la pièce n°7 n'est pas jointe…" date="22 mai · 17:32" me />
              <CollapsedMail from="Me A. Berger" preview="Veuillez recevoir mes excuses pour cet oubli…" date="23 mai · 09:14" />

              {/* Expanded — last message */}
              <div className="rounded-lg border border-zinc-200 bg-white">
                <header className="px-5 py-4 border-b border-zinc-100 flex items-start gap-3">
                  <Avatar initials="AB" tone="rose" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13.5px] font-semibold text-zinc-900">Me Antoine Berger</span>
                      <span className="text-[12px] text-zinc-500">&lt;a.berger@berger-delcourt.fr&gt;</span>
                    </div>
                    <div className="text-[11.5px] text-zinc-500 mt-0.5">
                      À&nbsp;: <span className="text-zinc-700">helene.vasseur@vasseur-marin.fr</span>
                      <span className="mx-1.5">·</span>
                      Cc&nbsp;: <span className="text-zinc-700">Jean Rousseau</span>
                    </div>
                  </div>
                  <span className="text-[11.5px] text-zinc-500 shrink-0">Aujourd'hui · 10:14</span>
                </header>
                <div className="px-5 py-5 text-[14px] leading-relaxed text-zinc-800 space-y-3">
                  <p>Chère consœur,</p>
                  <p>
                    Je vous confirme bien réception de votre courrier du 22 mai et vous prie de
                    trouver ci-joint les pièces complémentaires que vous avez sollicitées :
                  </p>
                  <ul className="list-disc pl-5 space-y-1 text-[13.5px]">
                    <li>Pièce n°12 — rapport d'expertise comptable du 14 mars 2026</li>
                    <li>Pièce n°13 — correspondance précontractuelle (juin 2025)</li>
                    <li>Pièce n°14 — protocole d'accord du 8 octobre 2025</li>
                  </ul>
                  <p>
                    Je me permets également de vous proposer un échange téléphonique cette semaine
                    afin que nous puissions évoquer la possibilité d'une transaction avant
                    l'audience du 4 juin.
                  </p>
                  <p className="pt-1">Je vous prie de croire, chère consœur, à l'expression de mes salutations confraternelles.</p>
                  <p className="text-zinc-500 text-[13px]">
                    Me Antoine Berger<br/>
                    Cabinet Berger &amp; Delcourt — Avocats au Barreau de Paris
                  </p>
                </div>
                {/* Attachments */}
                <div className="px-5 pb-4 flex flex-wrap gap-2">
                  {[
                    { name: "piece-12-expertise.pdf", size: "2.4 Mo" },
                    { name: "piece-13-correspondance.pdf", size: "840 Ko" },
                    { name: "piece-14-protocole.pdf", size: "320 Ko" },
                  ].map((a) => (
                    <button key={a.name} className="inline-flex items-center gap-2 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[12px] text-zinc-700 hover:bg-zinc-50">
                      <I.FileText size={12} className="text-zinc-500" />
                      <span>{a.name}</span>
                      <span className="text-zinc-400 tabular-nums">{a.size}</span>
                    </button>
                  ))}
                  <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12px] text-zinc-700 hover:bg-zinc-50">
                    <I.Plus size={11} />
                    Indexer dans le dossier
                  </button>
                </div>
              </div>

              {/* Alia summary card */}
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/60 px-5 py-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className="size-5 rounded-md bg-zinc-900 text-white grid place-items-center"><I.Sparkle size={11} /></span>
                  <span className="text-[12px] font-semibold text-zinc-900">Résumé Alia · ce fil</span>
                  <span className="text-[10.5px] text-zinc-400 tracking-wider uppercase ml-auto">local · 100 %</span>
                </div>
                <p className="text-[13px] text-zinc-700 leading-relaxed">
                  Me Berger transmet trois pièces complémentaires (rapport d'expertise, correspondance
                  précontractuelle, protocole d'accord). <strong className="text-zinc-900">Il propose un
                  échange en vue d'une transaction</strong> avant l'audience du 4 juin.
                </p>
                <div className="mt-2.5 flex items-center gap-1.5">
                  <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[11.5px] text-zinc-700 hover:bg-zinc-100">
                    <I.Plus size={11} />
                    Ajouter une tâche
                  </button>
                  <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[11.5px] text-zinc-700 hover:bg-zinc-100">
                    <I.Sparkle size={11} />
                    Préparer une réponse
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Footer actions */}
          <div className="px-6 py-3 border-t border-zinc-200 flex items-center justify-between shrink-0 bg-white">
            <div className="flex items-center gap-1.5">
              <button className="h-9 px-3.5 inline-flex items-center gap-2 rounded-md bg-zinc-900 text-white text-[13px] font-medium hover:bg-zinc-800">
                <I.Send size={13} />
                Répondre
              </button>
              <button className="h-9 px-3 inline-flex items-center gap-2 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-700 hover:bg-zinc-50">
                Répondre à tous
              </button>
              <button className="h-9 px-3 inline-flex items-center gap-2 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-700 hover:bg-zinc-50">
                Transférer
              </button>
            </div>
            <button className="h-9 px-3 inline-flex items-center gap-2 rounded-md text-[13px] text-zinc-500 hover:bg-zinc-100">
              <I.Archive size={13} />
              Archiver
            </button>
          </div>
        </section>
      </div>
    </MainShell>
  );
}

function CollapsedMail({ from, subject, preview, date, me }) {
  return (
    <button className="w-full text-left rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50/60 px-5 py-3 flex items-center gap-3">
      <Avatar initials={from.split(/[\s.]+/).map((s) => s[0]).join("").slice(0,2).toUpperCase()} tone={me ? "primary" : "zinc"} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-medium text-zinc-900">{from}</span>
          {subject && <span className="text-[12px] text-zinc-500 truncate">·  {subject}</span>}
        </div>
        <p className="text-[12px] text-zinc-500 truncate mt-0.5">{preview}</p>
      </div>
      <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">{date}</span>
    </button>
  );
}

// ────────────────────────────────────────────────────────────
// 09. Équipe — collaborateurs IA (agents)
// ────────────────────────────────────────────────────────────
const AGENTS = [
  {
    id: "sentinelle", name: "Sentinelle", role: "Veille jurisprudentielle",
    tone: "blue",
    description: "Surveille Cour de cassation, Conseil d'État et Légifrance pour repérer les arrêts pertinents pour vos dossiers actifs.",
    tools: [
      { icon: I.Gavel, label: "Cass." },
      { icon: I.Book, label: "Légifrance" },
      { icon: I.Mail, label: "Email" },
    ],
    schedule: "Tous les vendredis · 07:00",
    runs: 47, lastRun: "il y a 2 j", success: 100, status: "active",
  },
  {
    id: "indexeur", name: "Indexeur", role: "Indexation automatique des pièces",
    tone: "emerald",
    description: "Lit les emails du RPVA et des cabinets adverses, extrait les PJ, les classe et les indexe dans le bon dossier.",
    tools: [
      { icon: I.Mail, label: "RPVA" },
      { icon: I.FileText, label: "PDF reader" },
      { icon: I.Folder, label: "Dossiers" },
    ],
    schedule: "À chaque email entrant",
    runs: 312, lastRun: "il y a 14 min", success: 98, status: "active",
  },
  {
    id: "redacteur", name: "Rédacteur", role: "Conclusions, mémoires & contrats",
    tone: "amber",
    description: "Rédige sur instruction des conclusions, mémoires, NDA et contrats à partir de vos précédents et de la jurisprudence.",
    tools: [
      { icon: I.FileText, label: "Word" },
      { icon: I.Book, label: "Légifrance" },
      { icon: I.Database, label: "Précédents" },
    ],
    schedule: "Sur demande",
    runs: 28, lastRun: "hier · 17:42", success: 96, status: "active",
  },
  {
    id: "lucia", name: "Lucia", role: "Premier contact client",
    tone: "rose",
    description: "Répond automatiquement aux questions clients basiques par email. Escalade vers l'avocat si la demande est sensible.",
    tools: [
      { icon: I.Mail, label: "Outlook" },
      { icon: I.Database, label: "FAQ cabinet" },
    ],
    schedule: "Email entrant client",
    runs: 89, lastRun: "il y a 1 h", success: 92, status: "paused",
  },
  {
    id: "auditeur", name: "Auditeur", role: "Conformité Loi 25 / RGPD",
    tone: "primary",
    description: "Génère chaque mois le registre des traitements, vérifie les masquages PII et exporte l'audit pour le syndic.",
    tools: [
      { icon: I.ShieldCheck, label: "Audit" },
      { icon: I.Database, label: "Logs" },
      { icon: I.Download, label: "Export" },
    ],
    schedule: "1er du mois · 06:00",
    runs: 11, lastRun: "le 1er mai", success: 100, status: "active",
  },
  {
    id: "stratege", name: "Stratège", role: "Analyse de dossier entrant",
    tone: "blue",
    description: "Sur création d'un nouveau dossier, génère la synthèse, identifie les forces, faiblesses et risques procéduraux.",
    tools: [
      { icon: I.Folder, label: "Dossiers" },
      { icon: I.Book, label: "Jurisprudence" },
      { icon: I.Sparkle, label: "Alia" },
    ],
    schedule: "Nouveau dossier créé",
    runs: 6, lastRun: "il y a 4 j", success: 100, status: "draft",
  },
];

function TeamScreen() {
  return (
    <MainShell activeView="team">
      <div className="px-6 py-6 max-w-[1200px] mx-auto space-y-6">
        <PageHeader
          title="Équipe IA"
          description="Collaborateurs autonomes du cabinet. Chacun a un rôle, des outils et un déclenchement précis."
          action={
            <>
              <button className="h-9 px-3 inline-flex items-center gap-2 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-700 hover:bg-zinc-50">
                <I.Workflow size={13} />
                Modèles
              </button>
              <button className="h-9 px-3.5 inline-flex items-center gap-2 rounded-md bg-zinc-900 text-white text-[13px] font-medium hover:bg-zinc-800">
                <I.Plus size={13} />
                Nouveau collaborateur IA
              </button>
            </>
          }
        />

        <div className="grid grid-cols-4 gap-3">
          <StatCard icon={I.Bot}       label="Agents actifs"     value="4 / 6" detail="2 en pause / brouillon" />
          <StatCard icon={I.Lightning} label="Exécutions / mois" value="493"   detail="+ 18 % vs avril" accent="info" />
          <StatCard icon={I.Clock}     label="Temps gagné est."  value="32 h"  detail="ce mois — cabinet" accent="success" />
          <StatCard icon={I.CheckCircle} label="Taux de réussite" value="97 %" detail="moyenne 6 agents"   accent="success" />
        </div>

        {/* Tabs + filter */}
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-0.5 rounded-md bg-zinc-100 p-0.5">
            {[
              { id: "all",     label: "Tous",     count: 6, active: true },
              { id: "active",  label: "Actifs",   count: 4 },
              { id: "paused",  label: "En pause", count: 1 },
              { id: "draft",   label: "Brouillon",count: 1 },
            ].map((t) => (
              <button key={t.id}
                className={"h-8 px-3 inline-flex items-center gap-1.5 rounded text-[12.5px] " + (
                  t.active ? "bg-white text-zinc-900 font-medium shadow-sm" : "text-zinc-600 hover:text-zinc-900"
                )}>
                {t.label}
                <span className="text-[11px] text-zinc-400">{t.count}</span>
              </button>
            ))}
          </div>
          <div className="relative w-64">
            <I.Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              placeholder="Rechercher un agent…"
              className="w-full h-9 pl-8 pr-3 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/15"
            />
          </div>
        </div>

        {/* Grid of agent cards */}
        <div className="grid grid-cols-2 gap-3">
          {AGENTS.map((a) => <AgentCard key={a.id} a={a} />)}
        </div>
      </div>
    </MainShell>
  );
}

function AgentCard({ a }) {
  const statusMap = {
    active: { tone: "success", icon: I.Play, label: "Actif" },
    paused: { tone: "warning", icon: I.Pause, label: "En pause" },
    draft:  { tone: "muted",   icon: I.Pencil, label: "Brouillon" },
  };
  const s = statusMap[a.status];
  return (
    <div className="rounded-xl border border-zinc-200 bg-white hover:border-zinc-300 transition-colors cursor-pointer flex flex-col">
      <div className="px-5 py-4 flex items-start gap-3">
        <span className={"size-10 rounded-xl grid place-items-center shrink-0 " + (
          a.tone === "primary"  ? "bg-zinc-900 text-white" :
          a.tone === "blue"     ? "bg-blue-500/10 text-blue-600" :
          a.tone === "emerald"  ? "bg-emerald-500/10 text-emerald-600" :
          a.tone === "amber"    ? "bg-amber-500/10 text-amber-600" :
          "bg-rose-500/10 text-rose-600"
        )}>
          <I.Bot size={20} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <h3 className="text-[15px] font-semibold text-zinc-900 leading-tight">{a.name}</h3>
            <StatusBadge tone={s.tone} icon={s.icon}>{s.label}</StatusBadge>
          </div>
          <p className="text-[12px] text-zinc-500">{a.role}</p>
        </div>
        <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100"><I.More size={14} /></button>
      </div>

      <div className="px-5 pb-3">
        <p className="text-[12.5px] text-zinc-600 leading-relaxed">{a.description}</p>
      </div>

      <div className="px-5 pb-4">
        <div className="flex items-center gap-1.5 flex-wrap">
          {a.tools.map((t, i) => {
            const TIcon = t.icon;
            return (
              <span key={i} className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-zinc-200 bg-zinc-50 text-[11px] text-zinc-700">
                <TIcon size={11} className="text-zinc-500" />
                {t.label}
              </span>
            );
          })}
          <button className="inline-flex items-center justify-center size-6 rounded-md border border-dashed border-zinc-300 text-zinc-400 hover:border-zinc-400 hover:text-zinc-600">
            <I.Plus size={11} />
          </button>
        </div>
      </div>

      {/* Footer stats */}
      <div className="px-5 py-3 border-t border-zinc-100 mt-auto grid grid-cols-3 gap-3 text-[11.5px]">
        <div>
          <p className="text-zinc-400">Déclencheur</p>
          <p className="text-zinc-700 font-medium leading-tight mt-0.5">{a.schedule}</p>
        </div>
        <div>
          <p className="text-zinc-400">Exécutions</p>
          <p className="text-zinc-700 font-medium tabular-nums leading-tight mt-0.5">{a.runs}<span className="text-zinc-400 font-normal ml-1">· {a.lastRun}</span></p>
        </div>
        <div>
          <p className="text-zinc-400">Réussite</p>
          <p className="text-zinc-700 font-medium tabular-nums leading-tight mt-0.5">{a.success} %</p>
        </div>
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// 10. Agent Builder — éditeur visuel (n8n / Zapier style)
// ────────────────────────────────────────────────────────────
function AgentBuilderScreen() {
  return (
    <MainShell activeView="team" sidebarCollapsed
      breadcrumb={
        <>
          <span className="hover:text-zinc-900 cursor-pointer">Équipe IA</span>
          <I.ChevronRight size={11} />
          <span className="text-zinc-900">Sentinelle</span>
        </>
      }
    >
      {/* Top toolbar */}
      <div className="h-14 border-b border-zinc-200 bg-white px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100" title="Retour">
            <I.ChevronRight size={14} className="rotate-180" />
          </button>
          <span className="size-9 rounded-lg bg-blue-500/10 text-blue-600 grid place-items-center"><I.Bot size={17} /></span>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[15px] font-semibold text-zinc-900">Sentinelle</h1>
              <StatusBadge tone="success" icon={I.Play}>Actif</StatusBadge>
              <span className="text-[11px] text-zinc-400">v3 · enregistré il y a 12 min</span>
            </div>
            <p className="text-[11.5px] text-zinc-500 mt-0.5">Veille jurisprudentielle hebdomadaire — Cour de cassation &amp; Légifrance</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-700 hover:bg-zinc-50">
            <I.Play size={12} />
            Tester l'agent
          </button>
          <button className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-700 hover:bg-zinc-50">
            <I.Clock size={12} />
            Historique
          </button>
          <button className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 text-white text-[13px] font-medium hover:bg-zinc-800">
            Publier
          </button>
          <button className="size-9 grid place-items-center rounded-md border border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-100"><I.More size={15} /></button>
        </div>
      </div>

      <div className="flex flex-1 min-h-0 bg-white">
        {/* Blocks library */}
        <aside className="w-[220px] border-r border-zinc-200 bg-zinc-50/40 flex flex-col shrink-0 overflow-auto">
          <div className="p-3 border-b border-zinc-100">
            <div className="relative">
              <I.Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                placeholder="Glisser un bloc…"
                className="w-full h-9 pl-8 pr-3 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/15"
              />
            </div>
          </div>
          <BlockGroup label="Déclencheurs">
            <BlockItem icon={I.Clock}    name="Planification" subtitle="Cron · récurrent" />
            <BlockItem icon={I.Mail}     name="Email reçu"    subtitle="Outlook · RPVA" />
            <BlockItem icon={I.Folder}   name="Nouveau dossier" subtitle="Création de dossier" />
            <BlockItem icon={I.Upload}   name="Pièce ajoutée"  subtitle="Indexation" />
          </BlockGroup>
          <BlockGroup label="Outils">
            <BlockItem icon={I.Book}    name="Légifrance"      subtitle="Recherche article" />
            <BlockItem icon={I.Gavel}   name="Cour de cassation" subtitle="Veille décisions" />
            <BlockItem icon={I.Globe}   name="Recherche web"    subtitle="Veille externe" />
            <BlockItem icon={I.Database} name="Précédents cabinet" subtitle="Base locale" />
          </BlockGroup>
          <BlockGroup label="Logique">
            <BlockItem icon={I.Branch}  name="Condition"  subtitle="Si / sinon" />
            <BlockItem icon={I.Workflow} name="Boucle"    subtitle="Pour chaque dossier" />
          </BlockGroup>
          <BlockGroup label="Sorties">
            <BlockItem icon={I.Send}     name="Envoyer email"  subtitle="Compte Outlook" />
            <BlockItem icon={I.FileText} name="Créer document" subtitle=".docx / .pdf" />
            <BlockItem icon={I.Bell}     name="Notification"   subtitle="App Praxia" />
          </BlockGroup>
        </aside>

        {/* Canvas */}
        <section className="flex-1 relative overflow-hidden" style={{
          backgroundImage: "radial-gradient(circle, #e4e4e7 1px, transparent 1px)",
          backgroundSize: "16px 16px",
        }}>
          {/* Mini toolbar bottom-right */}
          <div className="absolute right-4 bottom-4 z-10 inline-flex items-center gap-0.5 rounded-md bg-white border border-zinc-200 shadow-sm p-1">
            <button className="size-7 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100">−</button>
            <span className="px-1.5 text-[11px] tabular-nums text-zinc-600">100 %</span>
            <button className="size-7 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100">+</button>
            <span className="w-px h-4 bg-zinc-200 mx-1" />
            <button className="size-7 grid place-items-center rounded text-zinc-500 hover:bg-zinc-100" title="Centrer">⊙</button>
          </div>

          {/* SVG connections */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ overflow: "visible" }}>
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,1 L9,5 L0,9 z" fill="#a1a1aa" />
              </marker>
            </defs>
            {/* Trigger -> Agent */}
            <path d="M 244,196 C 280,196 280,196 304,196" stroke="#a1a1aa" strokeWidth="1.5" fill="none" markerEnd="url(#arrow)" />
            {/* Agent -> Tool 1 */}
            <path d="M 544,170 C 580,170 580,80 620,80" stroke="#a1a1aa" strokeWidth="1.5" fill="none" markerEnd="url(#arrow)" />
            {/* Agent -> Tool 2 */}
            <path d="M 544,200 C 580,200 580,200 620,200" stroke="#a1a1aa" strokeWidth="1.5" fill="none" markerEnd="url(#arrow)" />
            {/* Agent -> Tool 3 */}
            <path d="M 544,230 C 580,230 580,320 620,320" stroke="#a1a1aa" strokeWidth="1.5" fill="none" markerEnd="url(#arrow)" />
            {/* Tools -> Output Email */}
            <path d="M 824,80 C 870,80 870,160 916,160" stroke="#a1a1aa" strokeWidth="1.5" fill="none" markerEnd="url(#arrow)" />
            <path d="M 824,200 C 870,200 870,180 916,180" stroke="#a1a1aa" strokeWidth="1.5" fill="none" markerEnd="url(#arrow)" />
            {/* Tools -> Output Dashboard */}
            <path d="M 824,320 C 870,320 870,260 916,260" stroke="#a1a1aa" strokeWidth="1.5" fill="none" markerEnd="url(#arrow)" />
          </svg>

          {/* Trigger node */}
          <Node x={48} y={156} tone="emerald" icon={I.Clock} title="Tous les vendredis 7:00" subtitle="Déclencheur · cron"
                inputs={0} outputs={1} />

          {/* Agent core node */}
          <Node x={304} y={140} w={240} tone="primary" icon={I.Bot} title="Sentinelle" subtitle="Agent — Gemma 4 26B · local"
                inputs={1} outputs={1} selected
                extra={
                  <div className="px-4 pb-3 -mt-1">
                    <div className="text-[10.5px] tracking-wider uppercase text-zinc-400 mb-1.5">Instruction</div>
                    <div className="text-[12px] text-zinc-700 leading-snug bg-zinc-50/60 rounded-md p-2 border border-zinc-200/70">
                      Trouver les arrêts &amp; textes récents pertinents pour les 5 dossiers actifs et rédiger une note hebdomadaire pour Hélène.
                    </div>
                  </div>
                }
          />

          {/* Tool nodes */}
          <Node x={620} y={50}  w={204} tone="blue"    icon={I.Gavel} title="Cour de cassation" subtitle="Veille décisions"
                inputs={1} outputs={1} />
          <Node x={620} y={170} w={204} tone="blue"    icon={I.Book}  title="Légifrance"        subtitle="Textes en vigueur"
                inputs={1} outputs={1} />
          <Node x={620} y={290} w={204} tone="zinc"    icon={I.Database} title="Précédents cabinet" subtitle="Base locale"
                inputs={1} outputs={1} />

          {/* Output nodes */}
          <Node x={916} y={140} w={200} tone="amber" icon={I.Send} title="Email à Hélène" subtitle="Sortie · Outlook"
                inputs={1} outputs={0} />
          <Node x={916} y={244} w={200} tone="amber" icon={I.Bell} title='Dashboard "À lire"' subtitle="Sortie · Praxia"
                inputs={1} outputs={0} />

          {/* Add step placeholder */}
          <button className="absolute" style={{ left: 916, top: 348, width: 200 }}>
            <div className="h-12 w-full rounded-lg border border-dashed border-zinc-300 bg-white/60 hover:bg-zinc-50 hover:border-zinc-400 text-zinc-400 hover:text-zinc-600 inline-flex items-center justify-center gap-1.5 text-[12px]">
              <I.Plus size={12} />
              Ajouter une étape
            </div>
          </button>
        </section>
      </div>
    </MainShell>
  );
}

function BlockGroup({ label, children }) {
  return (
    <div className="px-2 py-2">
      <div className="px-1.5 py-1 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-500">{label}</div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}
function BlockItem({ icon: Icon, name, subtitle }) {
  return (
    <button className="w-full px-2 py-1.5 flex items-center gap-2.5 rounded-md hover:bg-white hover:shadow-sm hover:border-zinc-200 border border-transparent text-left">
      <span className="size-7 rounded-md bg-white border border-zinc-200 grid place-items-center text-zinc-600 shrink-0">
        <Icon size={13} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-medium text-zinc-900 truncate">{name}</p>
        <p className="text-[10.5px] text-zinc-500 truncate">{subtitle}</p>
      </div>
    </button>
  );
}

function Node({ x, y, w = 200, tone, icon: Icon, title, subtitle, inputs, outputs, selected, extra }) {
  const toneMap = {
    primary: "bg-zinc-900 text-white",
    emerald: "bg-emerald-500/10 text-emerald-600",
    blue:    "bg-blue-500/10 text-blue-600",
    amber:   "bg-amber-500/10 text-amber-600",
    zinc:    "bg-zinc-200 text-zinc-700",
  };
  return (
    <div
      className={"absolute rounded-xl bg-white border " + (selected ? "border-zinc-900 shadow-lg ring-4 ring-zinc-900/10" : "border-zinc-200 shadow-sm")}
      style={{ left: x, top: y, width: w }}
    >
      <div className="px-3.5 py-3 flex items-start gap-2.5">
        <span className={"size-8 rounded-md grid place-items-center shrink-0 " + toneMap[tone]}>
          <Icon size={15} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[12.5px] font-semibold text-zinc-900 leading-tight truncate">{title}</p>
          <p className="text-[10.5px] text-zinc-500 leading-tight mt-0.5 truncate">{subtitle}</p>
        </div>
      </div>
      {extra}
      {/* Ports */}
      {inputs > 0 && (
        <span className="absolute size-2.5 rounded-full bg-white border-2 border-zinc-400" style={{ left: -5, top: 26 }} />
      )}
      {outputs > 0 && (
        <span className="absolute size-2.5 rounded-full bg-white border-2 border-zinc-400" style={{ right: -5, top: 26 }} />
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// 11. Réglages — page complète (multi-section)
// ────────────────────────────────────────────────────────────
const SETTINGS_NAV = [
  { group: "Compte", items: [
    { id: "profile",  label: "Profil",              icon: I.Users },
    { id: "security", label: "Sécurité",            icon: I.Lock },
    { id: "notifs",   label: "Notifications",       icon: I.Bell },
  ]},
  { group: "Cabinet", items: [
    { id: "cabinet",  label: "Cabinet",             icon: I.Building },
    { id: "members",  label: "Membres",             icon: I.Users, badge: "8" },
    { id: "billing",  label: "Facturation & sièges",icon: I.FileText },
  ]},
  { group: "Praxia", items: [
    { id: "model",     label: "Modèle IA local",     icon: I.Sparkle },
    { id: "library",   label: "Bibliothèque légale", icon: I.Book },
    { id: "storage",   label: "Stockage local",      icon: I.Database },
    { id: "connected", label: "Comptes connectés",   icon: I.Globe },
  ]},
  { group: "Système", items: [
    { id: "appearance", label: "Apparence",         icon: I.PanelLeft },
    { id: "shortcuts",  label: "Raccourcis clavier",icon: I.Command },
    { id: "advanced",   label: "Avancé",            icon: I.Settings },
  ]},
];

const SETTINGS_META = {
  profile:    { group: "Compte",  title: "Profil",                description: "Vos informations d'avocat — visibles sur les conclusions, mémoires et signatures de courriers." },
  security:   { group: "Compte",  title: "Sécurité",              description: "Mot de passe, second facteur, sessions et accès biométrique." },
  notifs:     { group: "Compte",  title: "Notifications",         description: "Quand Praxia vous alerte, par quel canal et à quelle fréquence." },
  cabinet:    { group: "Cabinet", title: "Cabinet",               description: "Informations légales et structurelles du cabinet. Visibles par tous les sièges." },
  members:    { group: "Cabinet", title: "Membres",               description: "Les confrères, collaborateurs et assistants du cabinet — et leurs rôles." },
  billing:    { group: "Cabinet", title: "Facturation & sièges",  description: "Plan en cours, sièges utilisés, méthode de paiement, factures." },
  model:      { group: "Praxia",  title: "Modèle IA local",       description: "Tout reste sur ce Mac. Choisissez le modèle qui équilibre vitesse et précision." },
  library:    { group: "Praxia",  title: "Bibliothèque légale",   description: "Packs juridiques installés et leurs mises à jour automatiques." },
  storage:    { group: "Praxia",  title: "Stockage local",        description: "Où Praxia range vos dossiers et combien d'espace il occupe." },
  connected:  { group: "Praxia",  title: "Comptes connectés",     description: "RPVA, Outlook, GED, Légifrance Pro — les outils que Praxia interroge en local." },
  appearance: { group: "Système", title: "Apparence",             description: "Thème, densité, taille de texte, langue." },
  shortcuts:  { group: "Système", title: "Raccourcis clavier",    description: "Naviguer vite, écrire vite, défendre vite." },
  advanced:   { group: "Système", title: "Avancé",                description: "Journaux, télémétrie, exports, mode développeur." },
};

function SettingsScreen({ active = "model" }) {
  const meta = SETTINGS_META[active] || SETTINGS_META.model;
  return (
    <MainShell activeView="settings" sidebarCollapsed>
      <div className="flex h-full min-h-0 bg-white">
        {/* Settings rail */}
        <aside className="w-[240px] border-r border-zinc-200 bg-zinc-50/40 flex flex-col shrink-0 overflow-auto">
          <div className="px-4 pt-5 pb-3">
            <h1 className="text-[15px] font-semibold text-zinc-900">Réglages</h1>
            <p className="text-[11.5px] text-zinc-500 mt-0.5">Vasseur &amp; Marin · 22 sièges</p>
          </div>
          <div className="px-2 pb-4">
            {SETTINGS_NAV.map((g) => (
              <div key={g.group} className="mb-3">
                <div className="px-2 pt-1 pb-1 text-[10.5px] font-semibold tracking-wider uppercase text-zinc-500">{g.group}</div>
                <div className="flex flex-col gap-0.5">
                  {g.items.map((it) => {
                    const Icon = it.icon;
                    const isActive = it.id === active;
                    return (
                      <button key={it.id}
                        className={"h-8 px-2 inline-flex items-center gap-2.5 rounded-md text-[13px] " + (
                          isActive ? "bg-zinc-900/[0.07] text-zinc-900 font-medium" : "text-zinc-600 hover:bg-zinc-900/[0.04]"
                        )}>
                        <Icon size={13} />
                        <span className="flex-1 text-left">{it.label}</span>
                        {it.badge && (
                          <span className="text-[10.5px] tabular-nums text-zinc-400">{it.badge}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Settings content */}
        <main className="flex-1 overflow-auto">
          <div className="max-w-[820px] mx-auto px-8 py-8 space-y-10">
            {/* Page header */}
            <header>
              <div className="flex items-center gap-2 text-[12px] text-zinc-500 mb-3">
                <span>Réglages</span>
                <I.ChevronRight size={10} />
                <span>{meta.group}</span>
                <I.ChevronRight size={10} />
                <span className="text-zinc-900">{meta.title}</span>
              </div>
              <h1 className="text-[24px] font-semibold tracking-tight text-zinc-900">{meta.title}</h1>
              <p className="text-[14px] text-zinc-500 mt-1.5 max-w-[600px]">{meta.description}</p>
            </header>

            {/* Dispatch */}
            {active === "profile"    && <ProfileSection />}
            {active === "security"   && <SecuritySection />}
            {active === "notifs"     && <NotifsSection />}
            {active === "cabinet"    && <CabinetSection />}
            {active === "members"    && <MembersSection />}
            {active === "billing"    && <BillingSection />}
            {active === "model"      && <ModelSection />}
            {active === "library"    && <LibrarySettingsSection />}
            {active === "storage"    && <StorageSection />}
            {active === "connected"  && <ConnectedSection />}
            {active === "appearance" && <AppearanceSection />}
            {active === "shortcuts"  && <ShortcutsSection />}
            {active === "advanced"   && <AdvancedSection />}
          </div>
        </main>
      </div>
    </MainShell>
  );
}

// ─── Section: Modèle IA local ─────────────────────────────────
function ModelSection() {
  return (
    <>
      <Section2 title="Modèle actif" description="Le modèle que Praxia utilise pour Alia et les agents IA.">
        <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
          <div className="px-5 py-4 flex items-start gap-4">
            <span className="size-11 rounded-xl bg-emerald-500/10 text-emerald-600 grid place-items-center shrink-0">
              <I.Sparkle size={20} />
            </span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-[15px] font-semibold text-zinc-900">Gemma 4 · 26B</h3>
                <StatusBadge tone="success" icon={I.ShieldCheck}>Local · zéro réseau</StatusBadge>
              </div>
              <p className="text-[12.5px] text-zinc-500 mt-1">
                Modèle français généraliste optimisé pour Apple Silicon. Adapté à la rédaction juridique et l'analyse de pièces.
              </p>
              <div className="mt-3 grid grid-cols-4 gap-3 text-[11.5px]">
                <div><p className="text-zinc-500">Taille</p><p className="text-zinc-900 font-medium tabular-nums">14.2 Go</p></div>
                <div><p className="text-zinc-500">Version</p><p className="text-zinc-900 font-mono text-[11px]">v0.4.2</p></div>
                <div><p className="text-zinc-500">Vitesse</p><p className="text-zinc-900 font-medium tabular-nums">~ 32 tok/s</p></div>
                <div><p className="text-zinc-500">Mis à jour</p><p className="text-zinc-900 font-medium">15 mai 2026</p></div>
              </div>
            </div>
            <div className="flex flex-col gap-2 shrink-0">
              <button className="h-8 px-3 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">Changer</button>
              <button className="h-8 px-3 rounded-md text-[12.5px] text-zinc-500 hover:bg-zinc-100">Détails</button>
            </div>
          </div>
        </div>
      </Section2>

      <Section2 title="Modèles disponibles" description="Installez un autre modèle pour comparer ou alterner.">
        <Card className="p-0 overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-zinc-50/60 border-b border-zinc-200">
              <tr className="text-left text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                <th className="py-2 px-4">Modèle</th>
                <th className="py-2">Taille</th>
                <th className="py-2">Vitesse</th>
                <th className="py-2">Statut</th>
                <th className="py-2 px-4 w-[120px]"></th>
              </tr>
            </thead>
            <tbody>
              {[
                { name: "Mistral Small 3", desc: "Polyvalent · multilingue", size: "8.4 Go", speed: "48 tok/s", state: "installed" },
                { name: "Llama 3.3 · 70B", desc: "Très précis · plus lent", size: "39.8 Go", speed: "14 tok/s", state: "available" },
                { name: "Qwen 2.5 · 32B", desc: "Optimisé code et tableurs", size: "18.4 Go", speed: "26 tok/s", state: "available" },
                { name: "Phi 4 · 14B", desc: "Léger pour Mac d'appoint", size: "8.0 Go", speed: "62 tok/s", state: "downloading", progress: 64 },
              ].map((m, i) => (
                <tr key={i} className="border-b border-zinc-100 last:border-b-0">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <span className="size-9 rounded-md bg-zinc-100 text-zinc-700 grid place-items-center"><I.Sparkle size={14} /></span>
                      <div>
                        <p className="font-medium text-zinc-900">{m.name}</p>
                        <p className="text-[11.5px] text-zinc-500">{m.desc}</p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-zinc-700 tabular-nums">{m.size}</td>
                  <td className="py-3 text-zinc-700 tabular-nums">{m.speed}</td>
                  <td className="py-3">
                    {m.state === "installed" && <StatusBadge tone="success" icon={I.Check}>Installé</StatusBadge>}
                    {m.state === "available" && <StatusBadge tone="muted" icon={I.Download}>Disponible</StatusBadge>}
                    {m.state === "downloading" && (
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-1.5 rounded-full bg-zinc-200 overflow-hidden">
                          <div className="h-full bg-zinc-900" style={{ width: m.progress + "%" }} />
                        </div>
                        <span className="text-[11px] text-zinc-500 tabular-nums">{m.progress} %</span>
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {m.state === "installed" && <button className="text-[12px] text-zinc-500 hover:text-zinc-900">Utiliser</button>}
                    {m.state === "available" && <button className="text-[12px] font-medium text-zinc-900 hover:underline">Télécharger</button>}
                    {m.state === "downloading" && <button className="text-[12px] text-zinc-500 hover:text-zinc-900">Annuler</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </Section2>

      <Section2 title="Réseau sortant" description="Praxia bloque par défaut toute connexion vers l'extérieur. Activez ce qui est nécessaire.">
        <Card className="p-0 overflow-hidden">
          <RowToggle icon={I.ShieldCheck} tone="emerald" title="Connexion sortante générale"
            description="Aucune donnée client ne peut quitter ce Mac sans votre validation explicite."
            value={false} locked
            meta={<StatusBadge tone="success" icon={I.Lock}>Verrouillé · politique cabinet</StatusBadge>} />
          <RowToggle icon={I.Book} tone="blue" title="Synchroniser Légifrance"
            description="Téléchargement quotidien des textes en vigueur. Pas de donnée client envoyée."
            value={true}
            meta={<span className="text-[11.5px] text-zinc-500">Dernière sync · aujourd'hui 04:12</span>} />
          <RowToggle icon={I.Gavel} tone="blue" title="Synchroniser Cour de cassation"
            description="Récupération des arrêts publiés. Aucun envoi sortant." value={true} />
          <RowToggle icon={I.Download} tone="zinc" title="Vérification des mises à jour Praxia"
            description="Une fois par semaine, demande à nos serveurs s'il existe une nouvelle version." value={true} last />
        </Card>
      </Section2>

      <DangerReset />
    </>
  );
}

// ─── Section: Profil ─────────────────────────────────────────
function ProfileSection() {
  return (
    <>
      <Section2 title="Identité" description="Le minimum nécessaire pour signer vos pièces.">
        <Card>
          <div className="px-5 py-5 flex gap-6">
            <div className="shrink-0 flex flex-col items-center gap-2">
              <div className="size-20 rounded-full bg-zinc-900 text-white grid place-items-center text-[24px] font-semibold">HV</div>
              <button className="text-[11.5px] text-zinc-500 hover:text-zinc-900">Modifier la photo</button>
            </div>
            <div className="flex-1 grid grid-cols-2 gap-x-6 gap-y-4">
              <FormField label="Prénom" defaultValue="Hélène" />
              <FormField label="Nom" defaultValue="Vasseur" />
              <FormField label="Civilité" defaultValue="Maître" />
              <FormField label="Email professionnel" defaultValue="helene.vasseur@vasseur-marin.fr" />
              <FormField label="Téléphone" defaultValue="+33 1 42 56 88 12" />
              <FormField label="Langue principale" defaultValue="Français (FR)" />
            </div>
          </div>
        </Card>
      </Section2>

      <Section2 title="Identifiant avocat" description="Visible automatiquement en pied de courriers générés par Praxia.">
        <Card>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-5">
            <FormField label="Barreau" defaultValue="Paris" />
            <FormField label="N° de toque" defaultValue="K 142" mono />
            <FormField label="N° CNBF" defaultValue="2018-03-457" mono />
            <FormField label="Date de prestation de serment" defaultValue="14 janvier 2003" />
            <FormField label="Spécialisations" defaultValue="Droit civil · Affaires" full />
            <FormField label="Biographie courte" defaultValue="Associée fondatrice, contentieux civil et commercial — 22 ans d'exercice." full textarea />
          </div>
        </Card>
      </Section2>

      <Section2 title="Signature électronique" description="Apposée en bas des documents générés par Praxia.">
        <Card>
          <div className="px-5 py-5 flex items-center gap-6">
            <div className="rounded-md border border-dashed border-zinc-300 bg-zinc-50 w-[260px] h-[88px] grid place-items-center">
              <span className="font-serif italic text-[28px] text-zinc-700" style={{ fontFamily: "cursive" }}>H. Vasseur</span>
            </div>
            <div className="flex flex-col gap-2">
              <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
                <I.Upload size={12} /> Importer une signature
              </button>
              <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md text-[12.5px] text-zinc-500 hover:bg-zinc-100">
                <I.Pencil size={12} /> Tracer à la souris
              </button>
            </div>
          </div>
        </Card>
      </Section2>
    </>
  );
}

// ─── Section: Sécurité ───────────────────────────────────────
function SecuritySection() {
  return (
    <>
      <Section2 title="Authentification" description="Comment vous vous identifiez sur ce Mac.">
        <Card className="p-0 overflow-hidden">
          <RowToggle icon={I.Lock} tone="primary" title="Mot de passe"
            description="Modifié il y a 28 jours · 14 caractères"
            value={true} meta={<button className="text-[12px] text-zinc-500 hover:text-zinc-900 underline mt-1">Changer le mot de passe</button>} />
          <RowToggle icon={I.ShieldCheck} tone="emerald" title="Authentification à deux facteurs (2FA)"
            description="Code à 6 chiffres via application authenticator. Obligatoire pour les sièges Cabinet."
            value={true} meta={<StatusBadge tone="success" icon={I.Check}>Configurée · Authy</StatusBadge>} />
          <RowToggle icon={I.Sparkle} tone="blue" title="Déverrouillage par Touch ID"
            description="Empreinte digitale pour ouvrir Praxia et confirmer une action sensible." value={true} />
          <RowToggle icon={I.Clock} tone="zinc" title="Verrouillage automatique"
            description="Praxia se verrouille après 5 minutes d'inactivité." value={true} last />
        </Card>
      </Section2>

      <Section2 title="Sessions actives" description="Les Macs et appareils actuellement connectés à votre compte.">
        <Card className="p-0 overflow-hidden">
          {[
            { device: "MacBook Pro 16'' · M3 Max", where: "Paris 8e · ce Mac", time: "actif maintenant", current: true },
            { device: "iMac · M2", where: "Cabinet — bureau secondaire", time: "il y a 3 j" },
            { device: "iPad Pro · M2", where: "Mobile · application iOS", time: "il y a 1 sem." },
          ].map((s, i, arr) => (
            <div key={i} className={"px-5 py-3.5 flex items-center gap-3 " + (i < arr.length - 1 ? "border-b border-zinc-100" : "")}>
              <span className="size-9 rounded-md bg-zinc-100 text-zinc-600 grid place-items-center shrink-0"><I.PanelLeft size={15} /></span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-[13.5px] font-medium text-zinc-900">{s.device}</p>
                  {s.current && <StatusBadge tone="success" icon={I.Check}>Cet appareil</StatusBadge>}
                </div>
                <p className="text-[11.5px] text-zinc-500 mt-0.5">{s.where} · {s.time}</p>
              </div>
              {!s.current && (
                <button className="text-[12px] text-red-600 hover:text-red-700">Révoquer</button>
              )}
            </div>
          ))}
        </Card>
      </Section2>

      <Section2 title="Confidentialité du contenu" description="Comment Praxia protège ce que vous écrivez et lisez.">
        <div className="grid grid-cols-2 gap-3">
          <ConformityCard icon={I.Lock} tone="primary" label="Chiffrement au repos" value="AES-256"
            description="Clé dérivée de la Secure Enclave · rotation auto chaque 90 j" cta="Détails" />
          <ConformityCard icon={I.Database} tone="blue" label="PII détectées ce mois" value="847"
            description="Masquées automatiquement avant tout traitement" cta="Voir les règles" />
        </div>
      </Section2>
    </>
  );
}

// ─── Section: Notifications ──────────────────────────────────
function NotifsSection() {
  return (
    <>
      <Section2 title="Canaux">
        <Card className="p-0 overflow-hidden">
          <RowToggle icon={I.Bell} tone="zinc" title="Notifications dans l'app" description="Affichées dans le centre de notifications Praxia." value={true} />
          <RowToggle icon={I.Mail} tone="blue" title="Email" description="Récap quotidien envoyé à 19h · pas de notification temps réel par mail." value={true}
            meta={<span className="text-[11.5px] text-zinc-500">Adresse : helene.vasseur@vasseur-marin.fr</span>} />
          <RowToggle icon={I.Sparkle} tone="emerald" title="Son système" description="Cloche discrète pour les événements critiques." value={false} last />
        </Card>
      </Section2>

      <Section2 title="Événements" description="Choisissez ce qui mérite d'interrompre votre travail.">
        <Card className="p-0 overflow-hidden">
          <RowToggle icon={I.Inbox} tone="primary" title="Nouveau message client" description="Email d'un client connu reçu." value={true} />
          <RowToggle icon={I.Gavel} tone="amber" title="Audience J-7" description="Rappel automatique 7 jours avant chaque audience." value={true} />
          <RowToggle icon={I.Alert} tone="amber" title="Délai procédural imminent" description="Prescription, recours, dépôt de conclusions." value={true} />
          <RowToggle icon={I.FileText} tone="blue" title="Pièce ajoutée à un dossier" description="Indexation automatique d'une nouvelle PJ." value={false} />
          <RowToggle icon={I.Sparkle} tone="emerald" title="Agent IA terminé" description="Une exécution Sentinelle/Indexeur/Rédacteur s'est terminée." value={true} />
          <RowToggle icon={I.Download} tone="zinc" title="Sync légale terminée" description="Une fois par jour à 04h00." value={false} last />
        </Card>
      </Section2>

      <Section2 title="Digest hebdomadaire" description="Un résumé du cabinet chaque lundi à 7h.">
        <Card>
          <div className="px-5 py-4 flex items-center gap-4">
            <span className="size-10 rounded-md bg-blue-500/10 text-blue-600 grid place-items-center shrink-0"><I.Mail size={16} /></span>
            <div className="flex-1">
              <p className="text-[13.5px] font-medium text-zinc-900">Recevoir le digest hebdo</p>
              <p className="text-[12px] text-zinc-500 mt-0.5">Audiences de la semaine, échéances, activité Alia, dossiers nouveaux. Aucune donnée client en clair.</p>
            </div>
            <Toggle on />
          </div>
        </Card>
      </Section2>
    </>
  );
}

// ─── Section: Cabinet ────────────────────────────────────────
function CabinetSection() {
  return (
    <>
      <Section2 title="Informations légales" description="Visibles automatiquement en pied de tous les courriers et conclusions.">
        <Card>
          <div className="px-5 py-5 grid grid-cols-2 gap-x-6 gap-y-4">
            <FormField label="Raison sociale" defaultValue="Vasseur & Marin AARPI" />
            <FormField label="Forme juridique" defaultValue="AARPI" />
            <FormField label="SIRET" defaultValue="824 117 543 00012" mono />
            <FormField label="TVA intracom." defaultValue="FR 12 824117543" mono />
            <FormField label="Barreau" defaultValue="Paris" />
            <FormField label="N° Toque cabinet" defaultValue="K 142" mono />
            <FormField label="Date de constitution" defaultValue="3 octobre 2018" />
            <FormField label="Capital" defaultValue="80 000 €" />
            <FormField label="Adresse" defaultValue="14 rue de Penthièvre, 75008 Paris" full />
          </div>
        </Card>
      </Section2>

      <Section2 title="Identité visuelle" description="Logo et signature commune utilisés par Alia pour rédiger.">
        <Card>
          <div className="px-5 py-5 flex items-center gap-6">
            <div className="size-24 rounded-lg border border-zinc-200 bg-zinc-50 grid place-items-center">
              <span className="font-semibold text-[20px] tracking-tight text-zinc-900">V&amp;M</span>
            </div>
            <div className="flex-1">
              <p className="text-[13.5px] font-medium text-zinc-900">Logo du cabinet</p>
              <p className="text-[12px] text-zinc-500 mt-0.5">PNG ou SVG · 512×512 minimum. Apparaît sur les .docx générés et l'export de registres.</p>
              <div className="flex items-center gap-2 mt-3">
                <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
                  <I.Upload size={12} /> Remplacer
                </button>
                <button className="h-8 px-3 text-[12.5px] text-zinc-500 hover:bg-zinc-100 rounded-md">Retirer</button>
              </div>
            </div>
          </div>
        </Card>
      </Section2>

      <Section2 title="Juridictions favorites" description="Praxia priorise la jurisprudence et les délais de ces juridictions.">
        <Card>
          <div className="px-5 py-4 flex items-center gap-2 flex-wrap">
            {["TGI Paris", "Cour d'appel de Paris", "Cass. 1re civ.", "Cass. com.", "Conseil d'État", "Trib. com. Paris"].map((j) => (
              <span key={j} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-zinc-200 bg-zinc-50 text-[12px] text-zinc-700">
                {j}
                <button className="text-zinc-400 hover:text-zinc-700"><I.X size={10} /></button>
              </span>
            ))}
            <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-dashed border-zinc-300 text-[12px] text-zinc-500 hover:border-zinc-400 hover:text-zinc-700">
              <I.Plus size={11} /> Ajouter
            </button>
          </div>
        </Card>
      </Section2>
    </>
  );
}

// ─── Section: Membres ────────────────────────────────────────
const TEAM_MEMBERS = [
  { name: "Hélène Vasseur",    role: "Associée fondatrice", roleTone: "primary", email: "helene.vasseur@vasseur-marin.fr",   ini: "HV", tone: "primary",  twofa: true,  last: "à l'instant",     access: "Admin" },
  { name: "Sophie Marin",      role: "Associée",            roleTone: "primary", email: "sophie.marin@vasseur-marin.fr",     ini: "SM", tone: "blue",     twofa: true,  last: "il y a 32 min",   access: "Admin" },
  { name: "Antoine Bréard",    role: "Collaborateur sr.",   roleTone: "info",    email: "antoine.breard@vasseur-marin.fr",   ini: "AB", tone: "amber",    twofa: true,  last: "il y a 2 h",      access: "Avocat" },
  { name: "Camille Rey",       role: "Collaboratrice",      roleTone: "info",    email: "camille.rey@vasseur-marin.fr",      ini: "CR", tone: "rose",     twofa: true,  last: "hier",            access: "Avocat" },
  { name: "Léa Petit",         role: "Assistante juridique",roleTone: "muted",   email: "lea.petit@vasseur-marin.fr",        ini: "LP", tone: "emerald",  twofa: false, last: "il y a 1 h",      access: "Assistant" },
  { name: "Julien Naudin",     role: "Avocat stagiaire",    roleTone: "muted",   email: "julien.naudin@vasseur-marin.fr",    ini: "JN", tone: "zinc",     twofa: true,  last: "il y a 4 h",      access: "Stagiaire" },
  { name: "Maxime Forest",     role: "Avocat fiscaliste",   roleTone: "info",    email: "maxime.forest@vasseur-marin.fr",    ini: "MF", tone: "blue",     twofa: true,  last: "il y a 5 j",      access: "Avocat" },
  { name: "Cécile Aubert",     role: "DAF cabinet",         roleTone: "muted",   email: "cecile.aubert@vasseur-marin.fr",    ini: "CA", tone: "amber",    twofa: false, last: "il y a 2 j",      access: "Gestion" },
];

function MembersSection() {
  return (
    <>
      <Section2
        title="Collaborateurs"
        description="15 sièges utilisés sur 22 · 8 humains, 6 agents IA, 1 invitation en attente."
        right={
          <button className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 text-white text-[13px] font-medium hover:bg-zinc-800">
            <I.Plus size={13} /> Inviter un confrère
          </button>
        }
      >
        <Card className="p-0 overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-zinc-50/60 border-b border-zinc-200">
              <tr className="text-left text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                <th className="py-2 px-4">Membre</th>
                <th className="py-2">Rôle</th>
                <th className="py-2">Accès</th>
                <th className="py-2">2FA</th>
                <th className="py-2">Dernière activité</th>
                <th className="py-2 px-4 w-[40px]"></th>
              </tr>
            </thead>
            <tbody>
              {TEAM_MEMBERS.map((m) => (
                <tr key={m.email} className="border-b border-zinc-100 last:border-b-0 hover:bg-zinc-50/60">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <Avatar initials={m.ini} tone={m.tone} />
                      <div>
                        <p className="font-medium text-zinc-900">{m.name}</p>
                        <p className="text-[11.5px] text-zinc-500">{m.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-zinc-700">{m.role}</td>
                  <td className="py-3">
                    <span className={"inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11.5px] " + (
                      m.access === "Admin" ? "bg-zinc-900 text-white" : "border border-zinc-200 bg-zinc-50 text-zinc-700"
                    )}>{m.access}</span>
                  </td>
                  <td className="py-3">
                    {m.twofa
                      ? <StatusBadge tone="success" icon={I.Check}>Activée</StatusBadge>
                      : <StatusBadge tone="warning" icon={I.Alert}>Inactive</StatusBadge>}
                  </td>
                  <td className="py-3 text-zinc-500 text-[12.5px]">{m.last}</td>
                  <td className="py-3 px-4">
                    <button className="size-7 grid place-items-center rounded-md hover:bg-zinc-100 text-zinc-500">
                      <I.More size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              <tr className="bg-amber-50/40 hover:bg-amber-50/60 cursor-pointer">
                <td className="py-3 px-4">
                  <div className="flex items-center gap-3">
                    <span className="size-9 rounded-full border border-dashed border-amber-400 text-amber-600 grid place-items-center"><I.Mail size={14} /></span>
                    <div>
                      <p className="font-medium text-zinc-900">Pierre Lamotte</p>
                      <p className="text-[11.5px] text-zinc-500">p.lamotte@vasseur-marin.fr · invité hier</p>
                    </div>
                  </div>
                </td>
                <td className="py-3 text-zinc-700">Collaborateur</td>
                <td className="py-3"><StatusBadge tone="warning" icon={I.Clock}>En attente</StatusBadge></td>
                <td className="py-3 text-zinc-500">—</td>
                <td className="py-3 text-zinc-500 text-[12.5px]">jamais connecté</td>
                <td className="py-3 px-4">
                  <button className="text-[11.5px] text-zinc-500 hover:text-zinc-900">Renvoyer</button>
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      </Section2>

      <Section2 title="Rôles & permissions" description="4 rôles préconfigurés. Modifiables par les admins.">
        <div className="grid grid-cols-2 gap-3">
          {[
            { name: "Admin", desc: "Accès complet, gestion du cabinet, facturation.", count: 2 },
            { name: "Avocat", desc: "Accès à tous les dossiers du cabinet, génération.", count: 4 },
            { name: "Assistant", desc: "Accès limité aux dossiers attribués, lecture.", count: 1 },
            { name: "Stagiaire", desc: "Accès supervisé, modifications soumises.", count: 1 },
          ].map((r) => (
            <Card key={r.name}>
              <div className="px-5 py-4">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-[14px] font-semibold text-zinc-900">{r.name}</p>
                  <span className="text-[11px] text-zinc-500 tabular-nums">{r.count} membre{r.count > 1 ? "s" : ""}</span>
                </div>
                <p className="text-[12.5px] text-zinc-500">{r.desc}</p>
                <button className="mt-3 text-[12px] text-zinc-500 hover:text-zinc-900 underline">Modifier les permissions</button>
              </div>
            </Card>
          ))}
        </div>
      </Section2>
    </>
  );
}

// ─── Section: Facturation & sièges ───────────────────────────
function BillingSection() {
  return (
    <>
      <Section2 title="Plan en cours">
        <Card>
          <div className="px-5 py-5 flex items-start gap-5">
            <span className="size-12 rounded-xl bg-zinc-900 text-white grid place-items-center shrink-0"><I.Building size={20} /></span>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <h3 className="text-[16px] font-semibold text-zinc-900">Cabinet</h3>
                <StatusBadge tone="success" icon={I.Check}>Actif</StatusBadge>
              </div>
              <p className="text-[12.5px] text-zinc-500 mt-1">Facturation annuelle · prochain renouvellement le 14 octobre 2026.</p>
              <div className="mt-4 grid grid-cols-3 gap-4">
                <div>
                  <p className="text-[11.5px] text-zinc-500">Sièges</p>
                  <p className="text-[20px] font-semibold tabular-nums text-zinc-900">15 / 22</p>
                  <div className="mt-1.5 h-1.5 rounded-full bg-zinc-200 overflow-hidden"><div className="h-full bg-zinc-900" style={{ width: "68%" }} /></div>
                </div>
                <div>
                  <p className="text-[11.5px] text-zinc-500">Coût mensuel HT</p>
                  <p className="text-[20px] font-semibold tabular-nums text-zinc-900">1 518 €</p>
                  <p className="text-[11.5px] text-zinc-500 mt-1">69 € × 22 sièges</p>
                </div>
                <div>
                  <p className="text-[11.5px] text-zinc-500">Prochain prélèvement</p>
                  <p className="text-[20px] font-semibold tabular-nums text-zinc-900">1<sup className="text-[12px] font-medium">er</sup> juin</p>
                  <p className="text-[11.5px] text-zinc-500 mt-1">CB · •••• 4421</p>
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-2 shrink-0">
              <button className="h-8 px-3 rounded-md bg-zinc-900 text-white text-[12.5px] font-medium hover:bg-zinc-800">Gérer les sièges</button>
              <button className="h-8 px-3 rounded-md text-[12.5px] text-zinc-500 hover:bg-zinc-100">Changer de plan</button>
            </div>
          </div>
        </Card>
      </Section2>

      <Section2 title="Méthode de paiement">
        <Card className="p-0 overflow-hidden">
          <div className="px-5 py-4 flex items-center gap-4 border-b border-zinc-100">
            <span className="w-12 h-8 rounded bg-zinc-900 text-white text-[10px] font-mono grid place-items-center tracking-wider">VISA</span>
            <div className="flex-1">
              <p className="text-[13.5px] font-medium text-zinc-900">Visa Business · •••• •••• •••• 4421</p>
              <p className="text-[11.5px] text-zinc-500 mt-0.5">Expire 09/2028 · Hélène Vasseur · par défaut</p>
            </div>
            <button className="text-[12px] text-zinc-500 hover:text-zinc-900">Modifier</button>
          </div>
          <div className="px-5 py-4 flex items-center gap-4">
            <span className="w-12 h-8 rounded border border-zinc-300 grid place-items-center text-[10px] text-zinc-600">SEPA</span>
            <div className="flex-1">
              <p className="text-[13.5px] font-medium text-zinc-900">Prélèvement SEPA · FR76 1027 8073 ••••</p>
              <p className="text-[11.5px] text-zinc-500 mt-0.5">BNP Paribas · cabinet</p>
            </div>
            <button className="text-[12px] text-zinc-500 hover:text-zinc-900">Modifier</button>
          </div>
        </Card>
      </Section2>

      <Section2 title="Historique des factures">
        <Card className="p-0 overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-zinc-50/60 border-b border-zinc-200">
              <tr className="text-left text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                <th className="py-2 px-4">N°</th>
                <th className="py-2">Date</th>
                <th className="py-2">Période</th>
                <th className="py-2 text-right pr-4">Montant HT</th>
                <th className="py-2">Statut</th>
                <th className="py-2 px-4 w-[80px]"></th>
              </tr>
            </thead>
            <tbody>
              {[
                { n: "INV-2026-05", d: "1 mai 2026",   p: "Mai 2026",     a: "1 518,00 €", s: "paid" },
                { n: "INV-2026-04", d: "1 avril 2026", p: "Avril 2026",   a: "1 518,00 €", s: "paid" },
                { n: "INV-2026-03", d: "1 mars 2026",  p: "Mars 2026",    a: "1 449,00 €", s: "paid" },
                { n: "INV-2026-02", d: "1 février 2026", p: "Février 2026", a: "1 449,00 €", s: "paid" },
                { n: "INV-2026-01", d: "1 janvier 2026", p: "Janvier 2026", a: "1 380,00 €", s: "paid" },
              ].map((inv, i) => (
                <tr key={i} className="border-b border-zinc-100 last:border-b-0 hover:bg-zinc-50/60">
                  <td className="py-3 px-4 font-mono text-[11.5px] text-zinc-700">{inv.n}</td>
                  <td className="py-3 text-zinc-700">{inv.d}</td>
                  <td className="py-3 text-zinc-500">{inv.p}</td>
                  <td className="py-3 pr-4 text-right tabular-nums font-medium text-zinc-900">{inv.a}</td>
                  <td className="py-3"><StatusBadge tone="success" icon={I.Check}>Payée</StatusBadge></td>
                  <td className="py-3 px-4 text-right">
                    <button className="text-[12px] text-zinc-500 hover:text-zinc-900 inline-flex items-center gap-1">
                      <I.Download size={11} /> PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </Section2>
    </>
  );
}

// ─── Section: Bibliothèque légale (settings) ─────────────────
function LibrarySettingsSection() {
  return (
    <>
      <Section2 title="Packs installés" description="Les codes et corpus juridiques téléchargés sur ce Mac.">
        <Card className="p-0 overflow-hidden">
          {[
            { name: "France · Code civil",         ver: "2026-05-20", size: "412 Mo", count: "2 487 articles", active: true },
            { name: "France · Code pénal",         ver: "2026-05-20", size: "286 Mo", count: "1 924 articles", active: true },
            { name: "France · Code de commerce",   ver: "2026-05-18", size: "354 Mo", count: "2 116 articles", active: true },
            { name: "France · Code du travail",    ver: "2026-05-18", size: "418 Mo", count: "3 542 articles", active: true },
            { name: "France · Jurisprudence Cass.", ver: "2026-05-20", size: "1.2 Go", count: "42 188 décisions", active: true },
          ].map((p, i, arr) => (
            <div key={i} className={"px-5 py-4 flex items-center gap-4 " + (i < arr.length - 1 ? "border-b border-zinc-100" : "")}>
              <span className="size-10 rounded-lg bg-zinc-100 text-zinc-700 grid place-items-center shrink-0"><I.Book size={16} /></span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-[13.5px] font-medium text-zinc-900">{p.name}</p>
                  <StatusBadge tone="success" icon={I.Check}>À jour</StatusBadge>
                </div>
                <p className="text-[11.5px] text-zinc-500 mt-0.5">
                  <code className="font-mono">{p.ver}</code> · {p.count} · {p.size}
                </p>
              </div>
              <Toggle on={p.active} />
              <button className="size-8 grid place-items-center rounded-md text-zinc-500 hover:bg-zinc-100"><I.More size={14} /></button>
            </div>
          ))}
        </Card>
      </Section2>

      <Section2 title="Synchronisation" description="Fréquence des mises à jour vers ce Mac. Téléchargement uniquement, jamais d'envoi.">
        <Card>
          <div className="px-5 py-4 grid grid-cols-2 gap-x-6 gap-y-4">
            <FormField label="Heure de sync" defaultValue="04:00" />
            <FormField label="Fenêtre autorisée" defaultValue="Toutes les nuits" />
            <FormField label="Volume max par jour" defaultValue="2 Go" />
            <FormField label="Source" defaultValue="Légifrance + Cass. + Dalloz" />
          </div>
        </Card>
      </Section2>

      <Section2 title="Packs disponibles" description="Étendez votre bibliothèque avec d'autres corpus.">
        <Card className="p-0 overflow-hidden">
          {[
            { name: "France · Conseil d'État",   ver: "2026-05-19", size: "640 Mo", desc: "Décisions du CE depuis 1989" },
            { name: "France · Cour des comptes", ver: "2026-05-19", size: "120 Mo", desc: "Rapports publics + arrêts" },
            { name: "UE · Cour de Justice",      ver: "2026-05-15", size: "830 Mo", desc: "Arrêts CJUE en français" },
            { name: "Doctrine Dalloz",           ver: "2026-05-10", size: "1.8 Go", desc: "Encyclopédie + JurisClasseur (licence)" },
          ].map((p, i, arr) => (
            <div key={i} className={"px-5 py-4 flex items-center gap-4 " + (i < arr.length - 1 ? "border-b border-zinc-100" : "")}>
              <span className="size-10 rounded-lg bg-zinc-50 text-zinc-500 grid place-items-center shrink-0"><I.Book size={16} /></span>
              <div className="flex-1 min-w-0">
                <p className="text-[13.5px] font-medium text-zinc-900">{p.name}</p>
                <p className="text-[11.5px] text-zinc-500 mt-0.5">{p.desc} · <code className="font-mono">{p.ver}</code> · {p.size}</p>
              </div>
              <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
                <I.Download size={12} /> Installer
              </button>
            </div>
          ))}
        </Card>
      </Section2>
    </>
  );
}

// ─── Section: Stockage local ─────────────────────────────────
function StorageSection() {
  return (
    <>
      <Section2 title="Emplacement actuel" description="Où Praxia range les dossiers clients et les modèles IA.">
        <Card>
          <div className="px-5 py-4 flex items-center gap-4">
            <span className="size-10 rounded-lg bg-zinc-100 text-zinc-700 grid place-items-center shrink-0"><I.Database size={16} /></span>
            <div className="flex-1 min-w-0">
              <p className="text-[13.5px] font-medium text-zinc-900 font-mono">/Volumes/Praxia/cabinet/</p>
              <p className="text-[11.5px] text-zinc-500 mt-0.5">Disque externe APFS · chiffré · macOS Time Machine actif</p>
            </div>
            <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
              <I.Folder size={12} /> Changer d'emplacement
            </button>
          </div>
        </Card>
      </Section2>

      <Section2 title="Occupation">
        <Card>
          <div className="px-5 py-5">
            <div className="flex items-baseline justify-between mb-2">
              <p className="text-[13.5px] font-medium text-zinc-900">84,2 Go utilisés sur 460 Go</p>
              <p className="text-[12px] text-zinc-500 tabular-nums">18 % occupé</p>
            </div>
            <div className="h-2 rounded-full bg-zinc-100 overflow-hidden flex">
              <div className="bg-zinc-900" style={{ width: "9%" }} title="Modèles IA" />
              <div className="bg-blue-500" style={{ width: "5%" }} title="Bibliothèque" />
              <div className="bg-emerald-500" style={{ width: "3%" }} title="Dossiers clients" />
              <div className="bg-amber-500" style={{ width: "1%" }} title="Caches" />
            </div>
            <div className="mt-4 grid grid-cols-4 gap-4 text-[12px]">
              <StorageLeg color="bg-zinc-900"     label="Modèles IA"      value="41 Go" />
              <StorageLeg color="bg-blue-500"     label="Bibliothèque"    value="22 Go" />
              <StorageLeg color="bg-emerald-500"  label="Dossiers"        value="14 Go" />
              <StorageLeg color="bg-amber-500"    label="Caches & index"  value="7,2 Go" />
            </div>
          </div>
        </Card>
      </Section2>

      <Section2 title="Sauvegarde">
        <Card className="p-0 overflow-hidden">
          <RowToggle icon={I.Database} tone="emerald" title="Time Machine"
            description="Sauvegarde macOS native vers disque externe. Aucune donnée envoyée vers nos serveurs."
            value={true} meta={<span className="text-[11.5px] text-zinc-500">Dernière sauvegarde · aujourd'hui 11:47</span>} />
          <RowToggle icon={I.Lock} tone="primary" title="Chiffrement local"
            description="AES-256 sur le disque d'export · clé Secure Enclave." value={true} />
          <RowToggle icon={I.Globe} tone="zinc" title="Sauvegarde chiffrée vers iCloud"
            description="Désactivée par défaut. Si activée, seules les métadonnées sont synchronisées (jamais les pièces)."
            value={false} last />
        </Card>
      </Section2>

      <DangerReset />
    </>
  );
}

function StorageLeg({ color, label, value }) {
  return (
    <div className="flex items-center gap-2">
      <span className={"size-2.5 rounded-sm " + color} />
      <div>
        <p className="text-zinc-500 leading-tight">{label}</p>
        <p className="text-zinc-900 font-medium tabular-nums leading-tight">{value}</p>
      </div>
    </div>
  );
}

// ─── Section: Comptes connectés ──────────────────────────────
function ConnectedSection() {
  const CONNECTORS = [
    { name: "RPVA",          desc: "Réseau Privé Virtuel des Avocats",     state: "connected", since: "depuis 14 mois", scope: "Mail entrant + envoi RPVA" },
    { name: "Microsoft 365", desc: "Outlook · Word · Excel · OneDrive",   state: "connected", since: "depuis 2 ans",   scope: "Mail · documents (lecture)" },
    { name: "Légifrance Pro", desc: "Accès professionnel à Légifrance",   state: "connected", since: "depuis 1 an",    scope: "Lecture textes & jurisprudence" },
    { name: "Dalloz",        desc: "Encyclopédie + JurisClasseur",        state: "available", since: null,             scope: "Lecture doctrine (licence cabinet)" },
    { name: "iManage Work",  desc: "GED juridique de référence",          state: "available", since: null,             scope: "Indexation des dossiers existants" },
    { name: "NetDocuments",  desc: "GED cloud souverain",                 state: "available", since: null,             scope: "Indexation alternative" },
    { name: "Apple Mail",    desc: "Mail natif macOS",                    state: "connected", since: "depuis 8 mois",  scope: "Mail entrant uniquement" },
    { name: "Apple Calendar",desc: "Calendrier macOS et iCloud",          state: "connected", since: "depuis 3 mois",  scope: "Audiences + échéances" },
  ];
  return (
    <Section2 title="Intégrations" description="Praxia ne demande aux services tiers que ce qui est strictement nécessaire. Tout le traitement reste local.">
      <div className="grid grid-cols-2 gap-3">
        {CONNECTORS.map((c) => {
          const connected = c.state === "connected";
          return (
            <Card key={c.name}>
              <div className="px-5 py-4 flex items-start gap-3">
                <span className="size-10 rounded-lg bg-zinc-100 text-zinc-700 grid place-items-center shrink-0 font-semibold text-[13px]">
                  {c.name.slice(0, 2)}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[13.5px] font-medium text-zinc-900">{c.name}</p>
                    {connected
                      ? <StatusBadge tone="success" icon={I.Check}>Connecté</StatusBadge>
                      : <StatusBadge tone="muted">Non connecté</StatusBadge>}
                  </div>
                  <p className="text-[12px] text-zinc-500 mt-0.5">{c.desc}</p>
                  <p className="text-[11.5px] text-zinc-500 mt-2">
                    {connected ? <>{c.scope} · <span className="text-zinc-400">{c.since}</span></> : c.scope}
                  </p>
                </div>
              </div>
              <div className="px-5 py-2.5 border-t border-zinc-100 flex items-center justify-between">
                <button className="text-[12px] text-zinc-500 hover:text-zinc-900">Voir les permissions</button>
                {connected
                  ? <button className="text-[12px] text-red-600 hover:text-red-700">Déconnecter</button>
                  : <button className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 text-white text-[12px] font-medium hover:bg-zinc-800">Connecter</button>}
              </div>
            </Card>
          );
        })}
      </div>
    </Section2>
  );
}

// ─── Section: Apparence ──────────────────────────────────────
function AppearanceSection() {
  return (
    <>
      <Section2 title="Thème">
        <div className="grid grid-cols-3 gap-3">
          {[
            { id: "light",  label: "Clair",  bg: "bg-white",  fg: "bg-zinc-100", active: true },
            { id: "dark",   label: "Sombre", bg: "bg-zinc-900", fg: "bg-zinc-700" },
            { id: "system", label: "Système", bg: "bg-gradient-to-br from-white to-zinc-900", fg: "bg-zinc-300" },
          ].map((t) => (
            <button key={t.id}
              className={"rounded-xl border bg-white p-3 flex flex-col gap-2 transition-colors " + (
                t.active ? "border-zinc-900 ring-2 ring-zinc-900/10" : "border-zinc-200 hover:border-zinc-300"
              )}>
              <div className={"h-20 rounded-md " + t.bg + " relative overflow-hidden"}>
                <span className={"absolute top-2 left-2 w-1/3 h-2 rounded " + t.fg} />
                <span className={"absolute top-5 left-2 w-2/3 h-1.5 rounded " + t.fg + " opacity-60"} />
                <span className={"absolute bottom-3 left-2 right-2 h-6 rounded " + t.fg + " opacity-40"} />
              </div>
              <div className="flex items-center justify-between text-[12.5px]">
                <span className={t.active ? "font-medium text-zinc-900" : "text-zinc-700"}>{t.label}</span>
                {t.active && <I.Check size={13} className="text-zinc-900" />}
              </div>
            </button>
          ))}
        </div>
      </Section2>

      <Section2 title="Densité" description="Ajuste l'espacement vertical de l'interface.">
        <div className="grid grid-cols-3 gap-3">
          {[
            { id: "compact",     label: "Compact",     desc: "Plus de contenu par écran", lines: 5 },
            { id: "default",     label: "Confortable", desc: "Recommandé",                lines: 4, active: true },
            { id: "spacious",    label: "Spacieux",    desc: "Plus de respiration",       lines: 3 },
          ].map((d) => (
            <button key={d.id}
              className={"rounded-xl border bg-white p-4 text-left " + (
                d.active ? "border-zinc-900 ring-2 ring-zinc-900/10" : "border-zinc-200 hover:border-zinc-300"
              )}>
              <div className="space-y-1.5 mb-3">
                {Array.from({ length: d.lines }).map((_, i) => (
                  <span key={i} className="block h-1.5 rounded bg-zinc-200" style={{ width: `${100 - i * 8}%` }} />
                ))}
              </div>
              <p className="text-[13px] font-medium text-zinc-900">{d.label}</p>
              <p className="text-[11.5px] text-zinc-500 mt-0.5">{d.desc}</p>
            </button>
          ))}
        </div>
      </Section2>

      <Section2 title="Texte & langue">
        <Card>
          <div className="px-5 py-5 grid grid-cols-2 gap-x-6 gap-y-4">
            <FormField label="Taille de texte" defaultValue="100 %" />
            <FormField label="Famille typographique" defaultValue="Inter · système" />
            <FormField label="Langue de l'interface" defaultValue="Français (FR)" />
            <FormField label="Langue de rédaction par défaut" defaultValue="Français juridique" />
          </div>
        </Card>
      </Section2>
    </>
  );
}

// ─── Section: Raccourcis clavier ─────────────────────────────
function ShortcutsSection() {
  const GROUPS = [
    { title: "Général", items: [
      { label: "Ouvrir la recherche universelle", keys: ["⌘", "K"] },
      { label: "Demander à Alia",                 keys: ["⌘", "L"] },
      { label: "Nouveau dossier",                 keys: ["⌘", "N"] },
      { label: "Aller à un dossier",              keys: ["⌘", "O"] },
      { label: "Notifications",                   keys: ["⌘", "⇧", "N"] },
    ]},
    { title: "Atelier dossier", items: [
      { label: "Onglet précédent / suivant",       keys: ["⌘", "←/→"] },
      { label: "Ouvrir la pièce sélectionnée",     keys: ["↵"] },
      { label: "Ajouter une note",                 keys: ["⌘", "⇧", "N"] },
      { label: "Surligner la sélection",           keys: ["⌘", "H"] },
      { label: "Insérer dans les conclusions",     keys: ["⌘", "I"] },
    ]},
    { title: "Édition", items: [
      { label: "Sauvegarder",                       keys: ["⌘", "S"] },
      { label: "Annuler",                           keys: ["⌘", "Z"] },
      { label: "Rétablir",                          keys: ["⌘", "⇧", "Z"] },
      { label: "Rechercher dans le document",       keys: ["⌘", "F"] },
    ]},
  ];
  return (
    <>
      {GROUPS.map((g) => (
        <Section2 key={g.title} title={g.title}>
          <Card className="p-0 overflow-hidden">
            {g.items.map((s, i, arr) => (
              <div key={i} className={"px-5 py-3 flex items-center justify-between " + (i < arr.length - 1 ? "border-b border-zinc-100" : "")}>
                <span className="text-[13px] text-zinc-700">{s.label}</span>
                <div className="flex items-center gap-1">
                  {s.keys.map((k, j) => (
                    <kbd key={j} className="inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded border border-zinc-200 bg-zinc-50 text-[11.5px] font-medium text-zinc-700">
                      {k}
                    </kbd>
                  ))}
                </div>
              </div>
            ))}
          </Card>
        </Section2>
      ))}
      <Section2 title="Personnalisation" description="Modifiez n'importe quel raccourci.">
        <Card>
          <div className="px-5 py-4 flex items-center gap-4">
            <span className="size-10 rounded-lg bg-zinc-100 text-zinc-700 grid place-items-center shrink-0"><I.Command size={16} /></span>
            <div className="flex-1">
              <p className="text-[13.5px] font-medium text-zinc-900">Profil de raccourcis</p>
              <p className="text-[12px] text-zinc-500 mt-0.5">Par défaut · réinitialisable à tout moment.</p>
            </div>
            <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
              <I.Pencil size={12} /> Modifier
            </button>
          </div>
        </Card>
      </Section2>
    </>
  );
}

// ─── Section: Avancé ─────────────────────────────────────────
function AdvancedSection() {
  return (
    <>
      <Section2 title="Télémétrie & diagnostics" description="Praxia ne collecte rien par défaut. Activez seulement si vous souhaitez nous aider.">
        <Card className="p-0 overflow-hidden">
          <RowToggle icon={I.Database} tone="zinc" title="Métriques d'usage anonymisées"
            description="Compteurs sans contenu : nombre d'écrans visités, durée moyenne par dossier. Aucune donnée client."
            value={false} />
          <RowToggle icon={I.Alert} tone="amber" title="Rapports de crash"
            description="Envoi automatique des piles d'erreur (sans contenu de fichier ni info client)."
            value={true} />
          <RowToggle icon={I.Sparkle} tone="emerald" title="Améliorer les modèles avec mon usage"
            description="Désactivé par défaut. Si activé, vos prompts (jamais les pièces) sont anonymisés et nous aident à améliorer Alia."
            value={false} last />
        </Card>
      </Section2>

      <Section2 title="Journaux">
        <Card className="p-0 overflow-hidden">
          {[
            { name: "Journal applicatif",        desc: "Démarrages, erreurs, mises à jour.",       size: "12 Mo" },
            { name: "Journal réseau sortant",    desc: "Toutes les requêtes — bloquées et sortantes.", size: "3.4 Mo" },
            { name: "Audit Loi 25 / RGPD",       desc: "Registre des traitements et accès.",       size: "1.2 Mo" },
            { name: "Audit Alia (prompts/outputs)", desc: "Toutes les conversations avec l'agent IA.", size: "84 Mo" },
          ].map((l, i, arr) => (
            <div key={i} className={"px-5 py-4 flex items-center gap-4 " + (i < arr.length - 1 ? "border-b border-zinc-100" : "")}>
              <span className="size-9 rounded-md bg-zinc-100 text-zinc-700 grid place-items-center shrink-0 font-mono text-[10px]">LOG</span>
              <div className="flex-1 min-w-0">
                <p className="text-[13.5px] font-medium text-zinc-900">{l.name}</p>
                <p className="text-[11.5px] text-zinc-500 mt-0.5">{l.desc} · {l.size}</p>
              </div>
              <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12px] text-zinc-700 hover:bg-zinc-50">
                <I.Download size={11} /> Exporter
              </button>
            </div>
          ))}
        </Card>
      </Section2>

      <Section2 title="Exporter mes données" description="Praxia est conçu pour ne jamais vous retenir.">
        <Card>
          <div className="px-5 py-4 flex items-center gap-4">
            <span className="size-10 rounded-lg bg-zinc-100 text-zinc-700 grid place-items-center shrink-0"><I.Download size={16} /></span>
            <div className="flex-1">
              <p className="text-[13.5px] font-medium text-zinc-900">Archive complète du cabinet</p>
              <p className="text-[12px] text-zinc-500 mt-0.5">Dossiers, pièces, conclusions, notes, audit. Format ouvert (.zip · contenu en .pdf/.docx + index .json).</p>
            </div>
            <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 text-white text-[12.5px] font-medium hover:bg-zinc-800">
              Préparer l'archive
            </button>
          </div>
        </Card>
      </Section2>

      <Section2 title="Mode développeur" description="Pour les administrateurs du cabinet uniquement.">
        <Card className="p-0 overflow-hidden">
          <RowToggle icon={I.Command} tone="primary" title="Activer la console développeur"
            description="Affiche le panneau de commandes avancé (touches ⌥⌘⇧D)." value={false} />
          <RowToggle icon={I.Workflow} tone="blue" title="API agents local (HTTP)"
            description="Expose une API locale 127.0.0.1:7787 pour automatiser depuis Shortcuts ou un autre outil."
            value={false} last />
        </Card>
      </Section2>

      <DangerReset />
    </>
  );
}

// ─── Helpers used by sections ────────────────────────────────
function FormField({ label, defaultValue, mono, full, textarea }) {
  return (
    <div className={full ? "col-span-2" : ""}>
      <label className="text-[11.5px] text-zinc-500 block mb-1">{label}</label>
      {textarea ? (
        <textarea
          defaultValue={defaultValue}
          rows={2}
          className="w-full px-3 py-2 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 resize-none"
        />
      ) : (
        <input
          type="text"
          defaultValue={defaultValue}
          className={"w-full h-9 px-3 rounded-md border border-zinc-200 bg-white text-[13px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 " + (mono ? "font-mono text-[12.5px]" : "")}
        />
      )}
    </div>
  );
}

function DangerReset() {
  return (
    <Section2 title="Zone sensible" description="Actions irréversibles.">
      <Card className="border-red-200">
        <div className="px-5 py-4 flex items-center gap-4">
          <span className="size-10 rounded-lg bg-red-500/10 text-red-600 grid place-items-center shrink-0">
            <I.Trash size={16} />
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-[13.5px] font-semibold text-zinc-900">Réinitialiser Praxia sur ce Mac</p>
            <p className="text-[12px] text-zinc-500 mt-0.5">Supprime modèles, index locaux et préférences. Les dossiers client restent à leur emplacement défini.</p>
          </div>
          <button className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white text-[12.5px] font-medium text-red-700 hover:bg-red-50 shrink-0">
            Réinitialiser
          </button>
        </div>
      </Card>
    </Section2>
  );
}

function Section2({ title, description, right, children }) {
  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-zinc-900">{title}</h2>
          {description && <p className="text-[12.5px] text-zinc-500 mt-0.5 max-w-[600px]">{description}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Field({ label, value, mono }) {
  return (
    <div>
      <p className="text-[11.5px] text-zinc-500 mb-1">{label}</p>
      <p className={"text-zinc-900 " + (mono ? "font-mono text-[12.5px]" : "font-medium text-[13.5px]")}>{value}</p>
    </div>
  );
}

function RowToggle({ icon: Icon, tone, title, description, value, meta, locked, last }) {
  const toneMap = {
    emerald: "bg-emerald-500/10 text-emerald-600",
    blue:    "bg-blue-500/10 text-blue-600",
    zinc:    "bg-zinc-100 text-zinc-600",
    primary: "bg-zinc-900 text-white",
  };
  return (
    <div className={"px-5 py-4 flex items-center gap-4 " + (last ? "" : "border-b border-zinc-100")}>
      <span className={"size-9 rounded-md grid place-items-center shrink-0 " + toneMap[tone]}>
        <Icon size={15} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[13.5px] font-medium text-zinc-900 flex items-center gap-2">
          {title}
          {locked && <I.Lock size={11} className="text-zinc-400" />}
        </p>
        <p className="text-[12px] text-zinc-500 mt-0.5">{description}</p>
        {meta && <div className="mt-1.5">{meta}</div>}
      </div>
      <Toggle on={value} disabled={locked} />
    </div>
  );
}

function Toggle({ on, disabled }) {
  return (
    <span className={"inline-block w-9 h-5 rounded-full relative transition-colors shrink-0 " + (
      disabled ? (on ? "bg-zinc-300" : "bg-zinc-200") :
      on ? "bg-zinc-900" : "bg-zinc-200"
    )}>
      <span className={"absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-all " + (on ? "left-[18px]" : "left-0.5")} />
    </span>
  );
}

function ConformityCard({ icon: Icon, tone, label, value, description, cta }) {
  const toneMap = {
    emerald: "bg-emerald-500/10 text-emerald-600",
    blue:    "bg-blue-500/10 text-blue-600",
    amber:   "bg-amber-500/10 text-amber-600",
    primary: "bg-zinc-900 text-white",
  };
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className={"size-9 rounded-md grid place-items-center shrink-0 " + toneMap[tone]}>
          <Icon size={15} />
        </span>
        <div className="min-w-0">
          <p className="text-[11.5px] text-zinc-500">{label}</p>
          <p className="text-[18px] font-semibold tabular-nums text-zinc-900 leading-none mt-0.5">{value}</p>
        </div>
      </div>
      <p className="text-[12px] text-zinc-500 leading-snug">{description}</p>
      <button className="mt-auto h-8 px-3 inline-flex items-center justify-center gap-1.5 rounded-md border border-zinc-200 bg-white text-[12.5px] text-zinc-700 hover:bg-zinc-50">
        {cta}
        <I.ArrowRight size={11} />
      </button>
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// 8. ⌘K — Command palette (polished)
// ────────────────────────────────────────────────────────────
function CommandPaletteScreen() {
  return (
    <div className="h-full w-full relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      {/* Background: dashboard blurred */}
      <div className="absolute inset-0">
        <DashboardScreen />
      </div>
      {/* Scrim */}
      <div className="absolute inset-0 bg-zinc-900/40 backdrop-blur-[3px]" />
      {/* Palette */}
      <div className="absolute inset-0 flex items-start justify-center pt-[120px]">
        <div className="w-[640px] rounded-xl bg-white border border-zinc-200 shadow-2xl overflow-hidden">
          {/* Input */}
          <div className="px-5 py-4 border-b border-zinc-100 flex items-center gap-3">
            <I.Search size={17} className="text-zinc-400 shrink-0" />
            <input
              type="text"
              defaultValue="prescription quinquennale"
              className="flex-1 h-7 outline-none text-[15px] font-medium text-zinc-900 placeholder:text-zinc-400 bg-transparent"
            />
            <span className="text-[11.5px] text-zinc-400">⎋</span>
          </div>

          <div className="py-2 max-h-[480px] overflow-auto">
            {/* Primary CTA — ask Alia */}
            <Section label="Demander à Alia">
              <PaletteRow
                accent
                icon={I.Sparkle}
                primary={<>« <span className="text-zinc-900">prescription quinquennale</span> »</>}
                secondary="Sur tout le cabinet · 5 dossiers indexés"
                shortcut="↵"
              />
            </Section>

            <Section label="Articles correspondants">
              <PaletteRow
                icon={I.Book}
                primary="Article 2224 — Prescription extinctive"
                secondary="Code civil · Livre III · Titre XX"
                meta="C. civ."
              />
              <PaletteRow
                icon={I.Book}
                primary="Article L. 110-4 — Prescription des obligations commerciales"
                secondary="Code de commerce · Livre I"
                meta="C. com."
              />
              <PaletteRow
                icon={I.Gavel}
                primary="Cass. 1re civ. — 18 mars 2026"
                secondary="Réticence dolosive · prescription invoquée à titre subsidiaire"
                meta="n° 24-21.847"
              />
            </Section>

            <Section label="Dossiers du cabinet">
              <PaletteRow
                icon={I.FileText}
                primary="Rousseau c. Lefèvre"
                secondary="Civil · Contentieux"
                meta="3 occurrences"
              />
              <PaletteRow
                icon={I.FileText}
                primary="SAS Méridien — Acquisition"
                secondary="Affaires · M&A"
                meta="1 occurrence"
              />
            </Section>

            <Section label="Actions">
              <PaletteRow icon={I.Plus} primary="Nouveau dossier" secondary="Démarrer un dossier client" />
              <PaletteRow icon={I.Sparkle} primary="Générer une conclusion" secondary="Modèle plaidoirie · mémoire · cassation" />
            </Section>
          </div>

          {/* Footer */}
          <div className="px-5 py-2.5 border-t border-zinc-100 flex items-center justify-between text-[11.5px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Recherche locale · aucun envoi réseau
            </span>
            <span className="inline-flex items-center gap-3">
              <span>↑↓ naviguer</span>
              <span>↵ ouvrir</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ label, children }) {
  return (
    <div className="pb-1">
      <div className="px-5 pt-2.5 pb-1.5 text-[10.5px] font-semibold tracking-[0.14em] uppercase text-zinc-400">{label}</div>
      <div>{children}</div>
    </div>
  );
}

function PaletteRow({ icon: Icon, primary, secondary, meta, shortcut, accent }) {
  return (
    <button className={"w-full px-5 py-2 flex items-center gap-3 text-left " + (
      accent ? "bg-zinc-900/[0.035] hover:bg-zinc-900/[0.05]" : "hover:bg-zinc-100/70"
    )}>
      <span className={"size-7 rounded-md grid place-items-center shrink-0 " + (
        accent ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600"
      )}>
        <Icon size={13} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[13.5px] text-zinc-900 truncate">{primary}</p>
        {secondary && <p className="text-[11.5px] text-zinc-500 truncate mt-0.5">{secondary}</p>}
      </div>
      {meta && <span className="text-[11px] text-zinc-400 shrink-0 tabular-nums">{meta}</span>}
      {shortcut && <span className="text-[12px] text-zinc-500 shrink-0">{shortcut}</span>}
    </button>
  );
}

Object.assign(window, {
  DashboardScreen,
  CasesScreen,
  CaseOverviewScreen,
  CaseAssistantScreen,
  CasePiecesScreen,
  DocumentReaderScreen,
  LibraryScreen,
  MessagesScreen,
  TeamScreen,
  AgentBuilderScreen,
  SettingsScreen,
  CommandPaletteScreen,
});

// ────────────────────────────────────────────────────────────
// Alia side-sheet variants — bubble open on top of normal pages
// ────────────────────────────────────────────────────────────

// On the dashboard, scope defaults to "Tout le cabinet".
function DashboardWithAliaScreen() {
  return (
    <MainShell activeView="dashboard" assistant={{ scope: "cabinet", view: "chat" }}>
      <div className="px-6 py-6 max-w-[1200px] mx-auto space-y-6">
        <div className="space-y-1">
          <h1 className="text-[24px] font-semibold tracking-tight text-zinc-900">Bonjour Hélène,</h1>
          <p className="text-[14px] text-zinc-500">Lundi 26 mai 2026 · voici l'état de votre cabinet.</p>
        </div>
        <div className="grid grid-cols-4 gap-3">
          <StatCard icon={I.FileText}    label="Dossiers actifs"  value="5"  detail="+1 cette semaine" />
          <StatCard icon={I.Alert}       label="Pièces à valider" value="12" detail="3 nouvelles aujourd'hui" accent="warning" />
          <StatCard icon={I.Gavel}       label="Conclusions du mois" value="8" detail="dont 2 cassation" accent="info" />
          <StatCard icon={I.ShieldCheck} label="Conformité"       value="94" detail="3 recommandations" accent="success" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Card>
            <CardHeader title="À traiter aujourd'hui" description="3 actions à finaliser avant 18 h" />
            <div className="px-5 py-3 space-y-2 text-[12.5px] text-zinc-600">
              <p>· Rousseau c. Lefèvre — pièce manquante</p>
              <p>· SAS Méridien — relire mémoire en cassation</p>
              <p>· Mme Tessier — notification d'audience</p>
            </div>
          </Card>
          <Card>
            <CardHeader title="Activité récente" description="7 derniers événements" />
            <div className="px-5 py-3 space-y-2 text-[12.5px] text-zinc-600">
              <p>Alia a généré <span className="font-medium text-zinc-900">Mémoire en défense.docx</span></p>
              <p>Pièce ajoutée à <span className="font-medium text-zinc-900">Rousseau c. Lefèvre</span></p>
              <p>Audit Loi 25 · <span className="font-medium text-zinc-900">registre exporté</span></p>
            </div>
          </Card>
        </div>
      </div>
    </MainShell>
  );
}

// In a case, scope defaults to that case.
function CaseWithAliaScreen() {
  return (
    <MainShell activeView="cases" activeCase="rousseau" sidebarCollapsed assistant={{ scope: "rousseau", view: "chat" }}>
      <CaseDetailHeader activeTab="overview" />
      <div className="px-6 py-6 space-y-5">
        <div className="grid grid-cols-4 gap-3">
          <StatCard icon={I.FileText} label="Pièces"          value="47" detail="3 ajoutées cette semaine" />
          <StatCard icon={I.Alert}    label="À valider"       value="2"  detail="expertise + correspondance" accent="warning" />
          <StatCard icon={I.Gavel}    label="Conclusions"     value="4"  detail="dernière modifiée hier" accent="info" />
          <StatCard icon={I.Clock}    label="Prochaine audience" value="J-9" detail="04 juin 2026" accent="default" />
        </div>
        <Card>
          <CardHeader title="Synthèse du dossier" description="Auto-générée par Alia · mise à jour il y a 1h" />
          <div className="px-5 py-4 text-[13px] text-zinc-700 leading-relaxed space-y-2">
            <p>
              M. Rousseau conteste la validité du compromis de cession signé avec la société Lefèvre.
              Le client invoque la <strong className="text-zinc-900">nullité pour vice du consentement</strong>
              {" "}(art. 1130 C. civ.) sur le fondement de la réticence dolosive.
            </p>
            <p>
              La partie adverse oppose à titre subsidiaire la prescription quinquennale et formule
              une demande reconventionnelle de 84 000 €.
            </p>
          </div>
        </Card>
      </div>
    </MainShell>
  );
}

// Same dashboard but with the scope picker visible inside the sheet.
function DashboardAliaPickerScreen() {
  return (
    <MainShell activeView="dashboard" assistant={{ scope: "cabinet", view: "picker" }}>
      <div className="px-6 py-6 max-w-[1200px] mx-auto space-y-6">
        <div className="space-y-1">
          <h1 className="text-[24px] font-semibold tracking-tight text-zinc-900">Bonjour Hélène,</h1>
          <p className="text-[14px] text-zinc-500">Lundi 26 mai 2026 · voici l'état de votre cabinet.</p>
        </div>
        <div className="grid grid-cols-4 gap-3">
          <StatCard icon={I.FileText}    label="Dossiers actifs"  value="5" />
          <StatCard icon={I.Alert}       label="Pièces à valider" value="12" accent="warning" />
          <StatCard icon={I.Gavel}       label="Conclusions"      value="8"  accent="info" />
          <StatCard icon={I.ShieldCheck} label="Conformité"       value="94" accent="success" />
        </div>
      </div>
    </MainShell>
  );
}

// Empty state — Alia just opened, no question yet.
function CaseAliaEmptyScreen() {
  return (
    <MainShell activeView="cases" activeCase="meridien" sidebarCollapsed assistant={{ scope: "meridien", view: "empty" }}>
      <CaseDetailHeader activeTab="overview" />
      <div className="px-6 py-6 space-y-5">
        <div className="grid grid-cols-4 gap-3">
          <StatCard icon={I.FileText} label="Pièces"             value="132" detail="closing J-3" />
          <StatCard icon={I.Alert}    label="Clauses à arbitrer" value="6"   accent="warning" />
          <StatCard icon={I.Gavel}    label="Versions du pacte"  value="3"   accent="info" />
          <StatCard icon={I.Clock}    label="Closing"            value="J-3" accent="default" />
        </div>
        <Card>
          <CardHeader title="Synthèse du dossier" description="Auto-générée par Alia" />
          <div className="px-5 py-4 text-[13px] text-zinc-700 leading-relaxed space-y-2">
            <p>
              Acquisition de la SAS Méridien par le groupe Aurillac. Closing prévu le 29 mai 2026.
              Trois points juridiques restent à arbitrer&nbsp;: clauses earn-out, garantie d'actif/passif,
              non-concurrence du cédant.
            </p>
          </div>
        </Card>
      </div>
    </MainShell>
  );
}

Object.assign(window, {
  DashboardWithAliaScreen,
  CaseWithAliaScreen,
  DashboardAliaPickerScreen,
  CaseAliaEmptyScreen,
});
