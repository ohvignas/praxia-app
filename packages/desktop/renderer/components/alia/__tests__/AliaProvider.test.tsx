import { describe, it, expect } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { AliaProvider } from "../AliaProvider";
import { useAlia } from "../useAlia";
import type { ReactNode } from "react";

const wrapper = ({ children }: { children: ReactNode }) => <AliaProvider>{children}</AliaProvider>;

describe("useAlia", () => {
  it("throws if used outside AliaProvider", () => {
    expect(() => renderHook(() => useAlia())).toThrow(
      "useAlia must be used within an AliaProvider",
    );
  });

  it("démarre sans brouillon", () => {
    const { result } = renderHook(() => useAlia(), { wrapper });
    expect(result.current.draft).toBeNull();
  });

  it("setDraft mémorise le texte à pré-remplir, clearDraft le consomme", () => {
    const { result } = renderHook(() => useAlia(), { wrapper });
    act(() => result.current.setDraft("Question"));
    expect(result.current.draft).toBe("Question");
    act(() => result.current.clearDraft());
    expect(result.current.draft).toBeNull();
  });
});
