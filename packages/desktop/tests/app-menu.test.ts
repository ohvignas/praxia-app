import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  Menu: { setApplicationMenu: vi.fn(), buildFromTemplate: vi.fn() },
  shell: { openExternal: vi.fn() },
}));

const links = vi.hoisted(() => ({ openExternalSafely: vi.fn(async () => "opened" as const) }));
vi.mock("../electron/external-links", () => links);

import { buildAppMenuTemplate } from "../electron/app-menu";

describe("buildAppMenuTemplate", () => {
  it("macOS: first label is appName, 5 top-level menus", () => {
    const template = buildAppMenuTemplate({ appName: "Praxia", isMac: true });
    expect(template[0].label).toBe("Praxia");
    expect(template).toHaveLength(5);
  });

  it("non-mac: first label is Édition, 4 top-level menus", () => {
    const template = buildAppMenuTemplate({ appName: "Praxia", isMac: false });
    expect(template[0].label).toBe("Édition");
    expect(template).toHaveLength(4);
  });

  it("Aide submenu contains FAQ Praxia item", () => {
    const template = buildAppMenuTemplate({ appName: "Praxia", isMac: false });
    const aide = template.find((m) => m.label === "Aide");
    expect(aide).toBeDefined();
    const submenu = aide?.submenu as Array<{ label?: string }> | undefined;
    expect(submenu?.some((item) => item.label === "FAQ Praxia")).toBe(true);
  });

  it("onOpenDocs callback is called when FAQ item is clicked", () => {
    const onOpenDocs = vi.fn();
    const template = buildAppMenuTemplate({ appName: "Praxia", isMac: false, onOpenDocs });
    const aide = template.find((m) => m.label === "Aide");
    const submenu = aide?.submenu as Array<{ label?: string; click?: () => void }> | undefined;
    const docItem = submenu?.find((item) => item.label === "FAQ Praxia");
    docItem?.click?.();
    expect(onOpenDocs).toHaveBeenCalledOnce();
  });

  it("sans onOpenDocs : FAQ Praxia ouvre la FAQ du portail praxia.illith.com via la règle des liens externes", () => {
    const template = buildAppMenuTemplate({ appName: "Praxia", isMac: false });
    const aide = template.find((m) => m.label === "Aide");
    const submenu = aide?.submenu as Array<{ label?: string; click?: () => void }> | undefined;
    submenu?.find((item) => item.label === "FAQ Praxia")?.click?.();
    expect(links.openExternalSafely).toHaveBeenCalledWith("https://praxia.illith.com/#faq");
  });
});

describe("buildAppMenuTemplate — mode sonde", () => {
  function clickDocs(probe: boolean, onOpenDocs?: () => void) {
    const template = buildAppMenuTemplate({ appName: "Praxia", isMac: false, probe, onOpenDocs });
    const aide = template.find((m) => m.label === "Aide");
    const submenu = aide?.submenu as Array<{ label?: string; click?: () => void }> | undefined;
    submenu?.find((item) => item.label === "FAQ Praxia")?.click?.();
  }

  it("en sonde, FAQ Praxia n'ouvre rien (ni lien externe ni onOpenDocs)", () => {
    links.openExternalSafely.mockClear();
    const onOpenDocs = vi.fn();
    clickDocs(true, onOpenDocs);
    clickDocs(true);
    expect(onOpenDocs).not.toHaveBeenCalled();
    expect(links.openExternalSafely).not.toHaveBeenCalled();
  });

  it("hors sonde, FAQ Praxia ouvre toujours la FAQ", () => {
    links.openExternalSafely.mockClear();
    clickDocs(false);
    expect(links.openExternalSafely).toHaveBeenCalledWith("https://praxia.illith.com/#faq");
  });
});
