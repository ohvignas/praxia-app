import * as net from "node:net";

export async function isTcpPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, "127.0.0.1");
  });
}

export async function resolveBackendPort(preferredPort: number): Promise<number> {
  if (await isTcpPortFree(preferredPort)) return preferredPort;
  return reserveEphemeralPort();
}

async function reserveEphemeralPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address !== null && typeof address !== "string") {
          resolve(address.port);
        } else {
          reject(new Error("Unable to reserve backend port"));
        }
      });
    });
  });
}
