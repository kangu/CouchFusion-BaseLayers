import type { CouchDBDesignDocument } from "#database/utils/couchdb";

export const productsDesignDocument: CouchDBDesignDocument = {
  _id: "_design/products",
  language: "javascript",
  views: {
    products_by_status: {
      map: `function (doc) { if (doc.type === 'product') emit([doc.status, doc.updatedAt, doc._id], null); }`,
    },
    products_by_status_and_type: {
      map: `function (doc) { if (doc.type === 'product') emit([doc.status, doc.productTypeId, doc.updatedAt, doc._id], null); }`,
    },
    products_by_type: {
      map: `function (doc) { if (doc.type === 'product') emit([doc.productTypeId, doc.updatedAt, doc._id], null); }`,
    },
    products_by_slug: {
      map: `function (doc) { if (doc.type === 'product' && doc.slug) emit(doc.slug, null); }`,
    },
    products_by_legacy_alias: {
      map: `function (doc) { if (doc.type === 'product' && Array.isArray(doc.legacyAliases)) doc.legacyAliases.forEach(function (alias) { emit(alias, null); }); }`,
    },
    products_by_category: {
      map: `function (doc) { if (doc.type === 'product' && Array.isArray(doc.categoryIds)) doc.categoryIds.forEach(function (id) { emit([id, doc.updatedAt, doc._id], null); }); }`,
    },
    products_by_updated_at: {
      map: `function (doc) { if (doc.type === 'product') emit([doc.updatedAt, doc._id], null); }`,
    },
    skus_by_product: {
      map: `function (doc) { if (doc.type === 'product_sku') emit([doc.productId, doc.createdAt, doc._id], null); }`,
    },
    skus_by_code: {
      map: `function (doc) { if (doc.type === 'product_sku' && doc.code) emit(doc.code, null); }`,
    },
    skus_by_status: {
      map: `function (doc) { if (doc.type === 'product_sku') emit([doc.status, doc.updatedAt, doc._id], null); }`,
    },
    categories_by_parent: {
      map: `function (doc) { if (doc.type === 'product_category') emit([doc.parentId || null, doc.sortOrder || 0, doc.name || doc._id], null); }`,
    },
    product_types_by_updated_at: {
      map: `function (doc) { if (doc.type === 'product_type' && doc.form && Array.isArray(doc.form.categories)) emit([doc.updatedAt, doc._id], null); }`,
    },
    product_types_by_slug: {
      map: `function (doc) { if (doc.type === 'product_type' && doc.form && Array.isArray(doc.form.categories) && doc.slug) emit(doc.slug, null); }`,
    },
    migrations_by_state: {
      map: `function (doc) { if (doc.type === 'product_migration') emit([doc.state, doc.updatedAt, doc._id], null); }`,
    },
    reservations_by_state_and_expiry: {
      map: `function (doc) { if (doc.type === 'product_stock_reservation') emit([doc.state, doc.expiresAt, doc._id], null); }`,
    },
  },
};
