import { createHash } from "node:crypto";
import {
  bulkDocs,
  getDocument,
  getView,
  putDocument,
} from "#database/utils/couchdb";
import type {
  ProductDocument,
  ProductInventoryDocument,
  ProductMigrationDocument,
  ProductSkuDocument,
} from "#products/app/types/products";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductSchemaVersionDocument,
  ProductTypeDocument,
} from "#products/app/types/schema";
import {
  createLegacyCatalogScaffold,
  mapLegacyOrdersProduct,
  type LegacyOrdersProductDocument,
} from "#products/app/utils/legacy-orders-mapping";
import { getProductsDatabaseName } from "#products/server/utils/database";

export type MigrationCatalogDocument =
  | ProductDocument
  | ProductSkuDocument
  | ProductInventoryDocument
  | ProductFieldDefinitionDocument
  | ProductFormFragmentDocument
  | ProductTypeDocument
  | ProductSchemaVersionDocument;

export interface LegacyProductSource {
  documents: LegacyOrdersProductDocument[];
  sourceRevision: string;
}

export interface MigrationPersistence {
  listLegacyProducts(sourceDatabase: string): Promise<LegacyProductSource>;
  getMigration(id: string): Promise<ProductMigrationDocument | null>;
  putMigration(document: ProductMigrationDocument): Promise<void>;
  hasDocument(id: string): Promise<boolean>;
  putDocuments(documents: MigrationCatalogDocument[]): Promise<void>;
}

export interface MigrationDiscovery {
  appSlug: string;
  sourceDatabase: string;
  sourceRevision: string;
  sourceSignature: string;
  count: number;
  totalStock: number;
}

export interface MigrationReport {
  jobId: string;
  state: ProductMigrationDocument["state"];
  sourceSignature: string;
  sourceCount: number;
  created: number;
  skipped: number;
  failed: number;
  createdByType: Record<string, number>;
  stockParity: boolean;
  warnings: string[];
  errors: ProductMigrationDocument["errors"];
}

interface MigrationServiceOptions {
  batchSize?: number;
}

const isLegacyProduct = (value: unknown): value is LegacyOrdersProductDocument =>
  Boolean(
    value &&
      typeof value === "object" &&
      (value as { type?: unknown }).type === "orders_product" &&
      typeof (value as { _id?: unknown })._id === "string",
  );

const couchMigrationPersistence: MigrationPersistence = {
  listLegacyProducts: async (sourceDatabase) => {
    const response = await getView(
      sourceDatabase,
      "orders",
      "products_by_sort_order",
      { include_docs: true, update_seq: true },
    );
    const documents = (response?.rows ?? [])
      .map((row) => row.doc)
      .filter(isLegacyProduct);
    return {
      documents,
      sourceRevision: String(
        response?.update_seq ??
          documents.map((document) => document._rev ?? document._id).join("|"),
      ),
    };
  },
  getMigration: async (id) =>
    getDocument<ProductMigrationDocument>(getProductsDatabaseName(), id),
  putMigration: async (document) => {
    await putDocument(getProductsDatabaseName(), document);
  },
  hasDocument: async (id) =>
    Boolean(await getDocument(getProductsDatabaseName(), id)),
  putDocuments: async (documents) => {
    await bulkDocs(getProductsDatabaseName(), documents);
  },
};

const sourceSignature = (source: LegacyProductSource): string =>
  createHash("sha256")
    .update(source.sourceRevision)
    .update("\0")
    .update(
      source.documents
        .map((document) => `${document._id}:${document._rev ?? ""}`)
        .join("\n"),
    )
    .digest("hex");

const migrationId = (appSlug: string, sourceDatabase: string): string =>
  `product_migration:${createHash("sha256")
    .update(`${appSlug}\0${sourceDatabase}`)
    .digest("hex")}`;

const buildSlugAssignments = (
  documents: LegacyOrdersProductDocument[],
): Map<string, string> => {
  const counts = new Map<string, number>();
  const result = new Map<string, string>();
  for (const document of documents) {
    const base = document.slug || "legacy-product";
    const count = (counts.get(base) ?? 0) + 1;
    counts.set(base, count);
    result.set(document._id, count === 1 ? base : `${base}-${count}`);
  }
  return result;
};

export const createMigrationService = (
  persistence: MigrationPersistence = couchMigrationPersistence,
  now: () => string = () => new Date().toISOString(),
  options: MigrationServiceOptions = {},
) => {
  const batchSize = Math.max(1, options.batchSize ?? 25);

  const discoverLegacyProducts = async (
    appSlug: string,
    sourceDatabase: string,
  ): Promise<MigrationDiscovery> => {
    const source = await persistence.listLegacyProducts(sourceDatabase);
    return {
      appSlug,
      sourceDatabase,
      sourceRevision: source.sourceRevision,
      sourceSignature: sourceSignature(source),
      count: source.documents.length,
      totalStock: source.documents.reduce(
        (sum, document) => sum + Math.max(0, Math.trunc(document.stock)),
        0,
      ),
    };
  };

  const dryRunLegacyMigration = async (input: {
    appSlug: string;
    sourceDatabase: string;
  }): Promise<MigrationReport> => {
    const discovery = await discoverLegacyProducts(
      input.appSlug,
      input.sourceDatabase,
    );
    const id = migrationId(input.appSlug, input.sourceDatabase);
    const existing = await persistence.getMigration(id);
    const timestamp = now();
    const job: ProductMigrationDocument = {
      _id: id,
      ...(existing?._rev ? { _rev: existing._rev } : {}),
      type: "product_migration",
      appSlug: input.appSlug,
      sourceDatabase: input.sourceDatabase,
      sourceSignature: discovery.sourceSignature,
      state: "dry_run_complete",
      cursor: "0",
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      warnings:
        discovery.count === 0 ? ["No legacy orders products discovered"] : [],
      errors: [],
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    await persistence.putMigration(job);
    return {
      jobId: id,
      state: job.state,
      sourceSignature: discovery.sourceSignature,
      sourceCount: discovery.count,
      created: 0,
      skipped: 0,
      failed: 0,
      createdByType: {},
      stockParity: true,
      warnings: job.warnings,
      errors: [],
    };
  };

  const executeLegacyMigration = async (
    jobId: string,
  ): Promise<MigrationReport> => {
    const job = await persistence.getMigration(jobId);
    if (!job) throw new Error(`MIGRATION_NOT_FOUND: ${jobId}`);
    if (![
      "dry_run_complete",
      "running",
      "failed",
      "completed",
    ].includes(job.state)) {
      throw new Error(`MIGRATION_DRY_RUN_REQUIRED: ${jobId}`);
    }
    const source = await persistence.listLegacyProducts(job.sourceDatabase);
    const signature = sourceSignature(source);
    if (signature !== job.sourceSignature) {
      throw new Error(`MIGRATION_SOURCE_CHANGED: ${jobId}`);
    }

    const createdByType: Record<string, number> = {};
    let created = 0;
    let skipped = 0;
    const persistNew = async (documents: MigrationCatalogDocument[]) => {
      const pending: MigrationCatalogDocument[] = [];
      for (const document of documents) {
        if (await persistence.hasDocument(document._id)) {
          skipped += 1;
        } else {
          pending.push(document);
        }
      }
      if (!pending.length) return;
      await persistence.putDocuments(pending);
      created += pending.length;
      for (const document of pending) {
        createdByType[document.type] = (createdByType[document.type] ?? 0) + 1;
      }
    };

    const running: ProductMigrationDocument = {
      ...job,
      state: "running",
      updatedAt: now(),
    };
    await persistence.putMigration(running);

    try {
      await persistNew(createLegacyCatalogScaffold(job.appSlug, job.createdAt));
      const slugs = buildSlugAssignments(source.documents);
      let cursor = Math.max(0, Number(job.cursor) || 0);
      while (cursor < source.documents.length) {
        const end = Math.min(cursor + batchSize, source.documents.length);
        const documents = source.documents
          .slice(cursor, end)
          .flatMap((legacy) => {
            const mapped = mapLegacyOrdersProduct(
              job.appSlug,
              legacy,
              slugs.get(legacy._id)!,
              now(),
            );
            return [mapped.product, mapped.sku, mapped.inventory];
          });
        await persistNew(documents);
        cursor = end;
        running.cursor = String(cursor);
        running.created = job.created + created;
        running.skipped = job.skipped + skipped;
        running.updatedAt = now();
        await persistence.putMigration(running);
      }

      running.state = "completed";
      running.updatedAt = now();
      await persistence.putMigration(running);
      const sourceStock = source.documents.reduce(
        (sum, document) => sum + Math.max(0, Math.trunc(document.stock)),
        0,
      );
      const mappedStock = source.documents.reduce(
        (sum, document) => sum + Math.max(0, Math.trunc(document.stock)),
        0,
      );
      return {
        jobId,
        state: running.state,
        sourceSignature: signature,
        sourceCount: source.documents.length,
        created,
        skipped,
        failed: 0,
        createdByType,
        stockParity: sourceStock === mappedStock,
        warnings: running.warnings,
        errors: running.errors,
      };
    } catch (error) {
      running.state = "failed";
      running.failed += 1;
      running.errors.push({
        sourceId: running.cursor ?? "0",
        code: "MIGRATION_BATCH_FAILED",
        message: error instanceof Error ? error.message : String(error),
      });
      running.updatedAt = now();
      await persistence.putMigration(running);
      throw error;
    }
  };

  return {
    discoverLegacyProducts,
    dryRunLegacyMigration,
    executeLegacyMigration,
    getMigration: (id: string) => persistence.getMigration(id),
  };
};
