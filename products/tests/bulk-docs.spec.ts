import { describe, expect, it } from "vitest";
import { assertBulkDocsSuccess } from "#database/utils/couchdb";

describe("CouchDB bulk write contract", () => {
  it("rejects per-document failures returned in a successful HTTP response", () => {
    expect(() => assertBulkDocsSuccess([
      { id: "product:one", ok: true, rev: "1-a" },
      { id: "product_sku:one:default", error: "conflict", reason: "Document update conflict." },
    ])).toThrow("product_sku:one:default: conflict");
  });
});
