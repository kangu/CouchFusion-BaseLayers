import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (path: string): string =>
  readFileSync(resolve(process.cwd(), path), "utf8");

const schemaWorkbenchSources = [
  "products/app/pages/admin/products/types/index.vue",
  "products/app/components/builder/ProductTypeOverview.vue",
  "products/app/components/builder/ProductTypeEditor.vue",
  "products/app/components/builder/ProductFormBuilder.vue",
  "products/app/components/builder/ProductFormSection.vue",
  "products/app/components/builder/ProductTypeFieldEditor.vue",
  "products/app/components/builder/ProductFieldOptionsEditor.vue",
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
    expect(css).not.toContain("--pa-focus");
    expect(css).not.toContain("label:has(input:focus-visible)");
    expect(css).not.toContain("box-shadow: var(--pa-focus)");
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
    const overview = source(
      "products/app/components/builder/ProductTypeOverview.vue",
    );
    const editor = source(
      "products/app/components/builder/ProductTypeEditor.vue",
    );
    expect(overview).toContain("pa-grid");
    expect(overview).toContain("pa-card");
    expect(overview).toContain("pa-list");
    expect(overview).toContain("pa-list-item");
    expect(overview).toContain("pa-button");
    expect(overview).toContain("aria-current");
    expect(editor).toContain("pa-stack");
    expect(editor).toContain("pa-card");
  });

  it("keeps native embedded-field controls and adjacent boolean labels", () => {
    const fields = source(
      "products/app/components/builder/ProductTypeFieldEditor.vue",
    );

    expect(fields).toContain(':data-testid="`field-type-${field.id}`"');
    expect(fields).toContain(':data-testid="`field-required-${field.id}`"');
    expect(fields).toContain(':data-testid="`field-public-${field.id}`"');
    expect(fields).toContain(':data-testid="`field-visible-${field.id}`"');
  });

  it("keeps Product Type overview facts in readable shared rows", () => {
    const overview = source(
      "products/app/components/builder/ProductTypeOverview.vue",
    );
    const css = source("products/app/assets/css/products-admin.css");

    expect(overview).not.toMatch(
      /\.summary-facts\s*\{[^}]*grid-template-columns:\s*repeat\(3/,
    );
    expect(overview).not.toContain("overflow-wrap: anywhere");
    expect(css).toMatch(
      /@media \(max-width: 800px\)[\s\S]*\.summary-facts > div\s*\{[\s\S]*grid-template-columns: minmax\(0, 1fr\)/,
    );
  });

  it("gives simple and variant SKU controls usable responsive widths", () => {
    const productEditor = source(
      "products/app/components/editor/ProductEditor.vue",
    );
    const skuEditor = source(
      "products/app/components/editor/ProductSkuEditor.vue",
    );
    const responsiveTracks =
      "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))";

    expect(productEditor).toContain(responsiveTracks);
    expect(skuEditor).toContain(responsiveTracks);
    expect(skuEditor).toContain('class="pe-sku-controls"');
    expect(skuEditor).not.toMatch(
      /\.pe-sku-row\s*\{[^}]*grid-template-columns:\s*2\.5rem\s+1\.3fr/,
    );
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
