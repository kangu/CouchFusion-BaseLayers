import type { CouchDBDesignDocument } from "#database/utils/couchdb";

// Lookups the routes need to keep slugs and SKUs unique. Listing uses _all_docs by prefix.
export const productsDesignDocument: CouchDBDesignDocument = {
  _id: "_design/products",
  language: "javascript",
  views: {
    products_by_slug: {
      map: "function (doc) { if (doc.type === 'product' && doc.slug) emit(doc.slug, null); }",
    },
    products_by_sku: {
      map: "function (doc) { if (doc.type !== 'product') return; if (doc.sku) emit(doc.sku, null); if (doc.productType === 'variable' && Array.isArray(doc.variations)) doc.variations.forEach(function (v) { if (v && v.sku) emit(v.sku, null); }); }",
    },
    categories_by_slug: {
      map: "function (doc) { if (doc.type === 'product_category' && doc.slug) emit(doc.slug, null); }",
    },
  },
};
