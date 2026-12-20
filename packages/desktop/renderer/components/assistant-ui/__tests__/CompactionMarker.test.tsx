import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { CompactionMarker } from "../CompactionMarker";

afterEach(() => cleanup());

describe("CompactionMarker", () => {
  it("affiche le libellé discret", () => {
    render(<CompactionMarker onView={() => {}} />);
    expect(screen.getByText(/résumé/i)).toBeTruthy();
  });

  it("déclenche onView au clic", () => {
    const onView = vi.fn();
    render(<CompactionMarker onView={onView} />);
    screen.getByRole("button").click();
    expect(onView).toHaveBeenCalledTimes(1);
  });
});
