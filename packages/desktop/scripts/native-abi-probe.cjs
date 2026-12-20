// Exécuté DANS le binaire Electron via ELECTRON_RUN_AS_NODE=1. Prouve que
// better-sqlite3-multiple-ciphers est compilé pour l'ABI de CET Electron :
// on le charge et on ouvre une base. Une incompat ABI lève ici (« compiled
// against a different Node.js version »). Le code de chiffrement (SQLCipher)
// est dans le même .node → l'ABI prouvée le couvre aussi.
try {
  const Database = require("better-sqlite3-multiple-ciphers");
  const db = new Database(":memory:");
  db.exec("CREATE TABLE probe (id INTEGER PRIMARY KEY)");
  db.prepare("INSERT INTO probe (id) VALUES (?)").run(1);
  const row = db.prepare("SELECT id FROM probe WHERE id = ?").get(1);
  db.close();
  if (!row || row.id !== 1) throw new Error("requete sanity echouee");
  process.stdout.write(`NATIVE_ABI_OK ${process.versions.modules}\n`);
  process.exit(0);
} catch (err) {
  const msg = err && err.message ? err.message : String(err);
  process.stdout.write(`NATIVE_ABI_FAIL ${msg}\n`);
  process.exit(1);
}
