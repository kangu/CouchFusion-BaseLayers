import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (path: string): string =>
  readFileSync(resolve(process.cwd(), path), "utf8");

describe("products admin visual system", () => {
  it("registers the Products-owned admin stylesheet", () => {
    const config = source("products/nuxt.config.ts");

    expect(config).toContain("./app/assets/css/products-admin.css");
    expect(config).toContain("css:");
  });

  it("defines scoped tokens and reusable application UI primitives", () => {
    const css = source("products/app/assets/css/products-admin.css");

    expect(css).toContain(".pa-frame {");
    for (const token of [
      "--pa-page",
      "--pa-surface",
      "--pa-text",
      "--pa-text-muted",
      "--pa-accent",
      "--pa-accent-soft",
      "--pa-border",
      "--pa-danger",
      "--pa-radius",
      "--pa-shadow",
      "--pa-focus",
    ]) {
      expect(css).toContain(token);
    }

    for (const primitive of [
      ".pa-page-header",
      ".pa-page-title",
      ".pa-page-description",
      ".pa-page-actions",
      ".pa-card",
      ".pa-panel",
      ".pa-button",
      ".pa-button--primary",
      ".pa-button--secondary",
      ".pa-button--danger",
      ".pa-list",
      ".pa-list-item",
      ".pa-empty",
      ".pa-status",
      ".pa-alert",
      ".pa-metrics",
    ]) {
      expect(css).toContain(`.pa-frame ${primitive}`);
    }

    expect(css).toContain(":focus-visible");
    expect(css).toContain("min-height: 2.75rem");
  });

  it("uses the shared frame vocabulary without legacy editorial treatments", () => {
    const frame = source("products/app/components/editor/ProductAdminFrame.vue");

    expect(frame).toContain("pa-page-header");
    expect(frame).toContain("pa-page-title");
    expect(frame).toContain("pa-page-description");
    expect(frame).toContain("pa-page-actions");
    expect(frame).not.toMatch(/Georgia|font-family:[^;]*(?:^|,)\s*serif/i);
    expect(frame).not.toMatch(/#eee6da|#fff8ed|#f3ece1/i);
    expect(frame).not.toContain("border-bottom:2px");
  });
});
