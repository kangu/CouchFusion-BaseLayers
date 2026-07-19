export type ProductStatus = "draft" | "active" | "archived";
export type ProductCommerceMode = "simple" | "variant";

export interface ProductDocument {
  _id: string;
  _rev?: string;
  type: "product";
  productTypeId: string;
  schemaVersion: number;
  commerceMode: ProductCommerceMode;
  name: string;
  slug: string;
  status: ProductStatus;
  categoryIds: string[];
  values: Record<string, unknown>;
  legacyAliases?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductSkuDocument {
  _id: string;
  _rev?: string;
  type: "product_sku";
  productId: string;
  code: string;
  name: string;
  status: ProductStatus;
  price: number;
  currency: string;
  isDefault: boolean;
  values: Record<string, unknown>;
  legacyAliases?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductCategoryDocument {
  _id: string;
  _rev?: string;
  type: "product_category";
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string;
  image: string;
  visible: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductInventoryDocument {
  _id: string;
  _rev?: string;
  type: "product_inventory";
  skuId: string;
  available: number;
  reserved: number;
  reservationQuantities?: Record<string, number>;
  updatedAt: string;
}

export type ProductStockReservationState =
  | "allocating"
  | "pending"
  | "committed"
  | "released"
  | "expired";

export interface ProductStockReservationItem {
  skuId: string;
  quantity: number;
}

export interface ProductStockReservationDocument {
  _id: string;
  _rev?: string;
  type: "product_stock_reservation";
  idempotencyKey: string;
  state: ProductStockReservationState;
  items: ProductStockReservationItem[];
  allocationProcessedSkuIds?: string[];
  orderId?: string;
  reason?: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  transition?: {
    targetState: Exclude<ProductStockReservationState, "allocating" | "pending">;
    processedSkuIds: string[];
    orderId?: string;
    reason?: string;
  };
}

export type ProductMigrationState =
  | "discovered"
  | "dry_run_complete"
  | "running"
  | "completed"
  | "failed";

export interface ProductMigrationDocument {
  _id: string;
  _rev?: string;
  type: "product_migration";
  appSlug: string;
  sourceDatabase: string;
  sourceSignature: string;
  state: ProductMigrationState;
  cursor: string | null;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  warnings: string[];
  errors: Array<{ sourceId: string; code: string; message: string }>;
  createdAt: string;
  updatedAt: string;
}
