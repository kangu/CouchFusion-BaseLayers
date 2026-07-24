import {
  initializeDatabase,
  validateCouchDBEnvironment,
} from "#database/utils/couchdb";
import { productsDesignDocument } from "../../utils/design-documents";
import { resolveProductsDatabaseName } from "../utils/database";

export const initializeProductsLayer = async (): Promise<void> => {
  const runtimeConfig = useRuntimeConfig();

  validateCouchDBEnvironment();
  await initializeDatabase(resolveProductsDatabaseName(runtimeConfig.dbLoginPrefix), [
    productsDesignDocument,
  ]);
};

export default async (): Promise<void> => {
  try {
    await initializeProductsLayer();
  } catch (error) {
    console.error("Products layer database initialization failed", error);
  }
};
