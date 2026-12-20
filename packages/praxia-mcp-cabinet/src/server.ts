import { readBootSecretFromFd } from "./boot-secret.js";
import { createCabinetMcpServer } from "./create-server.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

// Avant tout le reste : la clé de la base arrive par le descripteur 3, jamais par l'environnement de lancement (#520).
await readBootSecretFromFd(process.env);

const server = createCabinetMcpServer();

await server.connect(new StdioServerTransport());
