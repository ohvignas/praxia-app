import { describe, expect, it } from "vitest";

import { parseRobotsAllowed } from "../src/n3-url-scraper.js";

describe("parseRobotsAllowed", () => {
  it("allows any path when robots.txt is empty", () => {
    expect(parseRobotsAllowed("", "/foo")).toBe(true);
  });

  it("respects Disallow for User-agent: *", () => {
    const txt = `
User-agent: *
Disallow: /private
Disallow: /admin
    `;
    expect(parseRobotsAllowed(txt, "/private/foo")).toBe(false);
    expect(parseRobotsAllowed(txt, "/admin")).toBe(false);
    expect(parseRobotsAllowed(txt, "/public")).toBe(true);
  });

  it("ignores rules for other user-agents", () => {
    const txt = `
User-agent: BadBot
Disallow: /

User-agent: *
Disallow: /private
    `;
    expect(parseRobotsAllowed(txt, "/foo")).toBe(true);
    expect(parseRobotsAllowed(txt, "/private")).toBe(false);
  });

  it("ignores comments and blank lines", () => {
    const txt = `
# this is a comment
User-agent: *

Disallow: /private
    `;
    expect(parseRobotsAllowed(txt, "/private/x")).toBe(false);
    expect(parseRobotsAllowed(txt, "/")).toBe(true);
  });
});
