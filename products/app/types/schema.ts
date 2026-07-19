import type { ProductCommerceMode } from "./products";

export type ProductFieldScope = "product" | "sku" | "both";
export type ProductFieldPlacementScope = Exclude<ProductFieldScope, "both">;
export type ProductFieldValueType =
  | "string"
  | "number"
  | "boolean"
  | "money"
  | "image";

export interface ProductFieldOption {
  label: string;
  value: string | number;
}

export interface ProductFieldDefinitionDocument {
  _id: string;
  _rev?: string;
  type: "product_field_definition";
  id: string;
  key: string;
  label: string;
  description: string;
  helpText: string;
  rendererId: string;
  valueType: ProductFieldValueType;
  cardinality: "one" | "many";
  scope: ProductFieldScope;
  options: ProductFieldOption[];
  defaultValue?: unknown;
  required: boolean;
  public: boolean;
  status: "active" | "archived";
  createdAt: string;
  updatedAt: string;
}

export interface ProductFieldPlacement {
  id: string;
  fieldId: string;
  scope: ProductFieldPlacementScope;
  required?: boolean;
  helpText?: string;
  width: "full" | "half" | "third";
  visible: boolean;
}

export interface ProductFormSection {
  id: string;
  title: string;
  description: string;
  placements: ProductFieldPlacement[];
}

export interface ProductFormCategory {
  id: string;
  title: string;
  description: string;
  sections: ProductFormSection[];
}

export interface ProductFormLayout {
  categories: ProductFormCategory[];
}

export interface ProductFormFragmentDocument {
  _id: string;
  _rev?: string;
  type: "product_form_fragment";
  id: string;
  name: string;
  slug: string;
  status: "active" | "archived";
  layout: ProductFormLayout;
  createdAt: string;
  updatedAt: string;
}

export interface ProductTypeDocument {
  _id: string;
  _rev?: string;
  type: "product_type";
  id: string;
  name: string;
  slug: string;
  status: "draft" | "active" | "archived";
  commerceMode: ProductCommerceMode;
  fragmentIds: string[];
  localLayout: ProductFormLayout;
  publishedVersion: number | null;
  createdAt: string;
  updatedAt: string;
}

export type ProductFieldDefinitionSnapshot = Omit<
  ProductFieldDefinitionDocument,
  "_id" | "_rev"
>;

export interface ProductSchemaVersionDocument {
  _id: string;
  _rev?: string;
  type: "product_schema_version";
  productTypeId: string;
  version: number;
  commerceMode: ProductCommerceMode;
  layout: ProductFormLayout;
  definitions: Record<string, ProductFieldDefinitionSnapshot>;
  publishedBy: string;
  publishedAt: string;
}
