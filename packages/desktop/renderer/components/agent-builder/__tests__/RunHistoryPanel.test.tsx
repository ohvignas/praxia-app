import { render, screen, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";
import { RunHistoryPanel } from "../RunHistoryPanel";

afterEach(cleanup);

const runs = [
  {
    id: "r1",
    status: "success",
    started_at: "2026-06-01T07:00:00Z",
    finished_at: "2026-06-01T07:00:05Z",
    error: null,
    steps: [
      {
        id: "s1",
        run_id: "r1",
        node_id: "t",
        node_label: "Cron",
        status: "done",
        output: "{\"trigger\":\"cron\"}",
        error: null,
        ordinal: 1,
      },
      {
        id: "s2",
        run_id: "r1",
        node_id: "o",
        node_label: "Notification",
        status: "done",
        output: "{\"notified\":true,\"message\":\"OK\"}",
        error: null,
        ordinal: 2,
      },
    ],
  },
  {
    id: "r2",
    status: "error",
    started_at: "2026-05-31T07:00:00Z",
    finished_at: null,
    error: "boom",
    steps: [
      {
        id: "s3",
        run_id: "r2",
        node_id: "e",
        node_label: "Classement",
        status: "error",
        output: null,
        error: "quota dépassé",
        ordinal: 1,
      },
    ],
  },
];

describe("RunHistoryPanel", () => {
  it("lists past runs with status", () => {
    render(<RunHistoryPanel onClose={() => {}} runs={runs} />);
    expect(screen.getByText(/réussi|success/i)).toBeTruthy();
    expect(screen.getByText(/boom/)).toBeTruthy();
  });

  it("hides step details for standard tier and shows premium teaser", () => {
    render(<RunHistoryPanel onClose={() => {}} runs={runs} premium={false} />);
    expect(screen.queryByText("Cron")).toBeNull();
    expect(screen.queryByText(/Notification envoyée : OK/)).toBeNull();
    expect(screen.queryByText(/quota dépassé/)).toBeNull();
    expect(screen.getAllByText("Détails des modules inclus avec Premium.")).toHaveLength(2);
  });

  it("shows step details for premium tier", () => {
    render(<RunHistoryPanel onClose={() => {}} runs={runs} premium />);
    expect(screen.getByText("Cron")).toBeTruthy();
    expect(screen.getByText(/Notification envoyée : OK/)).toBeTruthy();
    expect(screen.getByText(/quota dépassé/)).toBeTruthy();
  });
});
