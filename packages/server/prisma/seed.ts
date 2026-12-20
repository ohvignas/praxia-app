import { PrismaClient } from "@prisma/client";
import { randomUUID, createHash } from "node:crypto";

const prisma = new PrismaClient();

function hashEntry(prev: string | null, payload: object): string {
  const data = (prev ?? "GENESIS") + JSON.stringify(payload);
  return createHash("sha256").update(data).digest("hex");
}

async function main() {
  console.log("[seed] Praxia dev seed starting…");

  // --- 1 Cabinet -------------------------------------------------
  const cabinet = await prisma.cabinet.upsert({
    where: { id: "seed-cabinet-dupont" },
    update: {},
    create: {
      id: "seed-cabinet-dupont",
      name: "Cabinet Dupont & Associés",
      plan: "cabinet",
      max_seats: 5,
      jurisdiction: "FR",
      pack_id: "avocats-fr",
    },
  });
  console.log(`[seed] Cabinet : ${cabinet.name}`);

  // --- 1 admin user --------------------------------------------
  // username unique → upsert par username
  const adminUser = await prisma.users.upsert({
    where: { username: "admin@dupont.fr" },
    update: {
      cabinet_id: cabinet.id,
      praxia_role: "admin",
      email: "admin@dupont.fr",
      full_name: "Maître Dupont",
    },
    create: {
      username: "admin@dupont.fr",
      // password = bcrypt("ChangeMe!42") — placeholder dev only
      password: "$2a$10$Wn1ZGTmcWWZIQS.dDuRWxOSNXxYsmZShoXJSh0YlPN5Lwr2vXqGdW",
      role: "admin",
      cabinet_id: cabinet.id,
      praxia_role: "admin",
      email: "admin@dupont.fr",
      full_name: "Maître Dupont",
      is_active: true,
    },
  });
  console.log(`[seed] User admin id=${adminUser.id}`);

  // --- 2 case files ---------------------------------------------
  const case1 = await prisma.case_file.upsert({
    where: { cabinet_id_reference: { cabinet_id: cabinet.id, reference: "DOSS-0001" } },
    update: {},
    create: {
      cabinet_id: cabinet.id,
      reference: "DOSS-0001",
      label: "Aff. Martin / SAS XYZ",
      client_name: "Martin Jean",
      sensitivity: "medium",
      jurisdiction: "FR",
      status: "active",
      created_by_id: adminUser.id,
    },
  });

  const case2 = await prisma.case_file.upsert({
    where: { cabinet_id_reference: { cabinet_id: cabinet.id, reference: "DOSS-0002" } },
    update: {},
    create: {
      cabinet_id: cabinet.id,
      reference: "DOSS-0002",
      label: "Procédure pénale Durand",
      client_name: "Durand Sophie",
      sensitivity: "high",
      jurisdiction: "FR",
      status: "active",
      created_by_id: adminUser.id,
    },
  });
  console.log(`[seed] Case files : ${case1.reference}, ${case2.reference}`);

  // --- LLM models (catalogue) -----------------------------------
  const modelsCatalog = [
    {
      slug: "phi-4-mini",
      name: "Phi-4 Mini",
      family: "phi",
      quantization: "Q5_K_M",
      min_ram_gb: 8,
      ollama_pull_id: "phi4:mini",
      status: "available",
    },
    {
      slug: "gemma4-e4b",
      name: "Gemma 4 E4B",
      family: "gemma",
      quantization: "Q4_K_M",
      min_ram_gb: 16,
      ollama_pull_id: "gemma4:e4b",
      status: "available",
    },
    {
      slug: "gemma4-26b",
      name: "Gemma 4 26B (MoE)",
      family: "gemma",
      quantization: "Q4_K_M",
      min_ram_gb: 32,
      ollama_pull_id: "gemma4:26b",
      status: "available",
    },
    {
      slug: "gemma4-31b",
      name: "Gemma 4 31B Dense",
      family: "gemma",
      quantization: "Q4_K_M",
      min_ram_gb: 48,
      ollama_pull_id: "gemma4:31b",
      status: "available",
    },
  ];
  for (const m of modelsCatalog) {
    await prisma.llm_model.upsert({
      where: { slug: m.slug },
      update: {},
      create: m,
    });
  }
  console.log(`[seed] LLM catalog : ${modelsCatalog.length} models`);

  // --- 6 agents (équipe Pack Avocats) ---------------------------
  const team = [
    { slug: "lea-veille-jurisprudence", name: "Léa", role: "Veille jurisprudence", prompt: "Tu surveilles la jurisprudence en droit civil français." },
    { slug: "marc-redaction-contrats", name: "Marc", role: "Rédaction de contrats", prompt: "Tu rédiges des contrats clairs et conformes au droit français." },
    { slug: "sophie-analyse-pieces", name: "Sophie", role: "Analyse de pièces", prompt: "Tu analyses les pièces du dossier et résumes les éléments clés." },
    { slug: "thomas-recherche-doctrine", name: "Thomas", role: "Recherche doctrine", prompt: "Tu cherches la doctrine pertinente à un point de droit." },
    { slug: "claire-redaction-conclusions", name: "Claire", role: "Rédaction conclusions", prompt: "Tu rédiges des conclusions structurées en droit français." },
    { slug: "antoine-suivi-echeances", name: "Antoine", role: "Suivi des échéances", prompt: "Tu surveilles les délais et alertes sur les échéances procédurales." },
  ];
  for (const a of team) {
    await prisma.agent.upsert({
      where: { id: `seed-agent-${a.slug}` },
      update: {},
      create: {
        id: `seed-agent-${a.slug}`,
        cabinet_id: cabinet.id,
        template_slug: a.slug,
        display_name: a.name,
        role: a.role,
        description: `Agent Praxia : ${a.role}`,
        system_prompt: a.prompt,
        allowed_tools_json: JSON.stringify(["web_search", "doc_index"]),
        allowed_sources_json: JSON.stringify(["legifrance.gouv.fr", "courdecassation.fr"]),
        trigger_type: "manual",
        status: "active",
      },
    });
  }
  console.log(`[seed] Agents : ${team.length} created`);

  // --- 1 audit_log (vérifie la Merkle chain init) ---------------
  const genesisPayload = {
    timestamp: new Date().toISOString(),
    user_id: adminUser.id,
    action_type: "config_change",
    routing_decision: "local",
    status: "success",
  };
  const entry_hash = hashEntry(null, genesisPayload);
  await prisma.audit_log.upsert({
    where: { id: "seed-audit-genesis" },
    update: {},
    create: {
      id: "seed-audit-genesis",
      ...genesisPayload,
      timestamp: new Date(),
      prev_log_hash: null,
      entry_hash,
    },
  });
  console.log(`[seed] Audit log genesis entry committed (hash=${entry_hash.slice(0, 12)}…)`);

  console.log("[seed] Done ✓");
}

main()
  .catch((e) => {
    console.error("[seed] FAILED", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
