import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (path: string): string =>
  readFileSync(resolve(process.cwd(), path), "utf8");

const schemaWorkbenchSources = [
  "products/app/pages/admin/products/types.vue",
  "products/app/pages/admin/products/fragments.vue",
  "products/app/pages/admin/products/fields.vue",
  "products/app/components/builder/ProductTypeEditor.vue",
  "products/app/components/builder/ProductFormFragmentEditor.vue",
  "products/app/components/builder/ProductFieldEditor.vue",
  "products/app/components/builder/ProductFormBuilder.vue",
  "products/app/components/builder/ProductFormCategory.vue",
  "products/app/components/builder/ProductFormSection.vue",
  "products/app/components/builder/ProductFieldPlacement.vue",
];

const vueSourcesBelow = (path: string): string[] =>
  readdirSync(resolve(process.cwd(), path), { withFileTypes: true }).flatMap(
    (entry) => {
      const entryPath = `${path}/${entry.name}`;
      if (entry.isDirectory()) return vueSourcesBelow(entryPath);
      return /\.(?:vue|css)$/.test(entry.name) ? [entryPath] : [];
    },
  );

describe("products admin visual system", () => {
  it("loads the Products stylesheet with the frame component", () => {
    const config = source("products/nuxt.config.ts");
    const frame = source(
      "products/app/components/editor/ProductAdminFrame.vue",
    );

    expect(frame).toContain(
      '<style src="../../assets/css/products-admin.css"></style>',
    );
    expect(config).not.toContain("./app/assets/css/products-admin.css");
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

  it("keeps stacked mobile form actions full width without stretching vertically", () => {
    const css = source("products/app/assets/css/products-admin.css");

    expect(css).toMatch(
      /@media \(max-width: 800px\)[\s\S]*:is\(\.summary-actions, \.form-actions\) button \{\s*flex: 0 0 auto;\s*width: 100%;/,
    );
  });

  it("keeps field dropdowns compact within the standard form column", () => {
    const css = source("products/app/assets/css/products-admin.css");

    expect(css).not.toContain(":is(.wide-field, .renderer-field)");
    expect(css).toContain(".pa-frame select option");
    expect(css).toContain("font-size: 0.875rem;");
  });

  it("styles the opened Products select picker instead of the OS popup", () => {
    const css = source("products/app/assets/css/products-admin.css");

    expect(css).toContain("@supports (appearance: base-select)");
    expect(css).toMatch(
      /\.pa-frame select,\s*\.pa-frame select::picker\(select\) \{\s*appearance: base-select;/,
    );
    expect(css).toContain(".pa-frame select::picker(select)");
    expect(css).toContain("max-height: min(20rem, 60vh);");
    expect(css).toContain("overflow-y: auto;");
    expect(css).toContain("box-shadow: var(--pa-shadow);");
    expect(css).toContain("min-height: 2.25rem;");
    expect(css).toContain(".pa-frame select option:checked");
    expect(css).toContain(".pa-frame select option::checkmark");
    expect(css).toContain(".pa-frame select::picker-icon");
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

  it("gives schema workbenches shared cards, lists, and actions", () => {
    for (const path of [
      "products/app/components/builder/ProductTypeEditor.vue",
      "products/app/components/builder/ProductFormFragmentEditor.vue",
      "products/app/components/builder/ProductFieldEditor.vue",
    ]) {
      const component = source(path);
      expect(component).toContain("pa-grid");
      expect(component).toContain("pa-card");
      expect(component).toContain("pa-list");
      expect(component).toContain("pa-list-item");
      expect(component).toContain("pa-button");
      expect(component).toContain("aria-current");
    }
  });

  it("keeps native schema controls and adjacent boolean labels", () => {
    const fields = source(
      "products/app/components/builder/ProductFieldEditor.vue",
    );

    expect(fields).toContain('<select\n            data-testid="field-renderer"');
    expect(fields).toContain('data-testid="required-option"');
    expect(fields).toContain('data-testid="public-option"');
    expect(fields).toContain('data-testid="save-field"');
    expect(fields).toContain('data-testid="cancel-editing"');
  });

  it("removes legacy editorial treatments from schema workbenches", () => {
    const workbenches = schemaWorkbenchSources.map(source).join("\n");

    expect(workbenches).not.toMatch(/Georgia|font-family:[^;]*(?:^|,)\s*serif/i);
    expect(workbenches).not.toMatch(/#eee6da|#fff8ed|#f3ece1/i);
    expect(workbenches).not.toMatch(/rotate\(|repeating-linear-gradient/i);
    expect(workbenches).not.toMatch(/border(?:-top|-bottom)?:\s*2px/i);
  });

  it("uses shared surfaces across catalog and operational pages", () => {
    const expectedPrimitives: Record<string, string[]> = {
      "products/app/pages/admin/products/index.vue": [
        "catalog-table pa-card",
        "catalog-empty pa-empty",
      ],
      "products/app/pages/admin/products/new.vue": ["type-gate pa-card"],
      "products/app/pages/admin/products/categories.vue": [
        "category-workbench pa-grid",
        "category-list pa-card",
        "category-form pa-card",
        "empty pa-empty",
      ],
      "products/app/pages/admin/products/migrations.vue": [
        "migration-state pa-card",
      ],
      "products/app/components/editor/ProductEditor.vue": [
        "pe-editor pa-stack",
        "pe-card pa-card",
      ],
      "products/app/components/editor/ProductSkuEditor.vue": [
        "pe-sku-editor pa-card",
      ],
    };

    for (const [path, primitives] of Object.entries(expectedPrimitives)) {
      const component = source(path);
      for (const primitive of primitives) expect(component).toContain(primitive);
    }
  });

  it("removes legacy editorial treatments from every Products UI source", () => {
    const productsUi = vueSourcesBelow("products/app").map(source).join("\n");

    expect(productsUi).not.toMatch(/Georgia|font-family:[^;]*(?:^|,)\s*serif/i);
    expect(productsUi).not.toMatch(/#eee6da|#fff8ed|#f3ece1/i);
    expect(productsUi).not.toMatch(/rotate\(|repeating-linear-gradient/i);
    expect(productsUi).not.toMatch(/border(?:-top|-bottom)?:\s*2px/i);
  });
});
