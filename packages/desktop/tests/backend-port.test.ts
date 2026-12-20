import * as net from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { isTcpPortFree, resolveBackendPort } from "../electron/backend-port";

const servers: net.Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
  servers.length = 0;
});

describe("backend port resolution", () => {
  it("keeps the preferred port when it is free", async () => {
    const port = await reservePort();
    const server = servers.pop();
    await closeServer(server);

    await expect(resolveBackendPort(port)).resolves.toBe(port);
  });

  it("uses another local port when the preferred port is already occupied", async () => {
    const occupiedPort = await reservePort();

    const resolvedPort = await resolveBackendPort(occupiedPort);

    expect(resolvedPort).not.toBe(occupiedPort);
    await expect(isTcpPortFree(resolvedPort)).resolves.toBe(true);
  });
});

async function reservePort(): Promise<number> {
  const server = net.createServer();
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("port reservation failed");
  return address.port;
}

async function closeServer(server: net.Server | undefined): Promise<void> {
  if (server === undefined) return;
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
}
