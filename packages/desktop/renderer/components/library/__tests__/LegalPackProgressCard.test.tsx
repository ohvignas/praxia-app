import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { LegalPackProgressCard } from "../LegalPackProgressCard";
import type { PackDownloadState } from "@/hooks/useDownloadProgress";

const GB = 1024 ** 3;

afterEach(() => cleanup());

describe("LegalPackProgressCard", () => {
  it("phase download : titre « Téléchargement », pourcentage, ETA et octets", () => {
    const pack: PackDownloadState = {
      percent: 42,
      phase: "download",
      bytesDownloaded: 1.5 * GB,
      totalBytes: 3.6 * GB,
      etaSec: 120,
    };
    const { getByText, container } = render(<LegalPackProgressCard pack={pack} />);
    expect(getByText(/Téléchargement de la bibliothèque juridique France/)).toBeTruthy();
    expect(getByText(/42 %/)).toBeTruthy();
    expect(getByText(/~2 min restant/)).toBeTruthy();
    // Octets téléchargés / total visibles (honnêteté de la progression).
    expect(container.textContent).toContain("Go");
    // Barre de progression à la largeur du pourcentage.
    const bar = container.querySelector('[style*="width: 42%"]');
    expect(bar).not.toBeNull();
  });

  it("phase d'installation (decompress) : titre « Installation »", () => {
    const pack: PackDownloadState = { percent: 95, phase: "decompress" };
    const { getByText } = render(<LegalPackProgressCard pack={pack} />);
    expect(getByText(/Installation de la bibliothèque juridique France/)).toBeTruthy();
    expect(getByText(/95 %/)).toBeTruthy();
  });

  it("variant banner : rendu compact avec titre + pourcentage", () => {
    const pack: PackDownloadState = { percent: 10, phase: "download" };
    const { getByText, container } = render(
      <LegalPackProgressCard pack={pack} variant="banner" />,
    );
    expect(getByText(/Téléchargement de la bibliothèque juridique France/)).toBeTruthy();
    expect(getByText(/10 %/)).toBeTruthy();
    // Une barre est présente même en bannière (largeur bornée à un minimum visible).
    expect(container.querySelector('[style*="width:"]')).not.toBeNull();
  });

  it("largeur de barre bornée à un minimum visible quand le pourcentage est très bas", () => {
    const pack: PackDownloadState = { percent: 0, phase: "download" };
    const { container } = render(<LegalPackProgressCard pack={pack} />);
    // 0 % → barre à 2 % (sinon invisible). Jamais 0.
    expect(container.querySelector('[style*="width: 2%"]')).not.toBeNull();
  });
});
