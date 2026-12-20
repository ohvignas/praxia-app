import { beforeEach, describe, expect, it, vi } from "vitest";

import si from "systeminformation";

import { detectHardware } from "../src/hardware-detector.js";

vi.mock("systeminformation", () => ({
  default: {
    mem: vi.fn(),
    cpu: vi.fn(),
    graphics: vi.fn(),
    fsSize: vi.fn(),
  },
}));

const mockedSi = vi.mocked(si);

beforeEach(() => {
  vi.clearAllMocks();
  mockedSi.mem.mockResolvedValue({ total: 32 * 1024 ** 3 } as never);
  mockedSi.cpu.mockResolvedValue({ manufacturer: "Apple", brand: "M3 Max" } as never);
  mockedSi.graphics.mockResolvedValue({
    controllers: [{ vendor: "Apple", model: "Integrated", memoryTotal: 36 * 1024 }],
  } as never);
  mockedSi.fsSize.mockResolvedValue([
    { mount: "/", available: 512 * 1024 ** 3 },
  ] as never);
});

describe("detectHardware", () => {
  it("maps RAM, CPU, GPU and root filesystem into HardwareInfo", async () => {
    const hw = await detectHardware();

    expect(hw).toEqual({
      ramGb: 32,
      cpuArch: "Apple M3 Max",
      diskFreeGb: 512,
      gpu: {
        vendor: "Apple",
        model: "Integrated",
        vramGb: 36,
      },
    });
  });

  it("uses C: as root filesystem fallback and omits GPU when none exists", async () => {
    mockedSi.graphics.mockResolvedValue({ controllers: [] } as never);
    mockedSi.fsSize.mockResolvedValue([
      { mount: "D:", available: 10 * 1024 ** 3 },
      { mount: "C:", available: 42 * 1024 ** 3 },
    ] as never);

    const hw = await detectHardware();

    expect(hw.diskFreeGb).toBe(42);
    expect(hw.gpu).toBeUndefined();
  });

  it("defaults GPU vendor/model and disk space when source data is incomplete", async () => {
    mockedSi.graphics.mockResolvedValue({
      controllers: [{ memoryTotal: undefined }],
    } as never);
    mockedSi.fsSize.mockResolvedValue([{ mount: "/data", available: 99 }] as never);

    const hw = await detectHardware();

    expect(hw.diskFreeGb).toBe(0);
    expect(hw.gpu).toEqual({
      vendor: "unknown",
      model: "unknown",
      vramGb: undefined,
    });
  });
});
