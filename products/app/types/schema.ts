import type { ProductCommerceMode } from "./products";

export type ProductCoreFieldType =
  | "text"
  | "textarea"
  | "number"
  | "boolean"
  | "select"
  | "multiselect"
  | "money"
  | "image"
  | "sku";

export type ProductFieldValueType =
  | "string"
  | "number"
  | "boolean"
  | "money"
  | "image";

export interface ProductFieldOption {
  label: string;
  value: string;
}

export interface ProductTypeField {
  id: string;
  key: string;
  label: string;
  fieldType: ProductCoreFieldType;
  scope: "product" | "sku";
  required: boolean;
  public: boolean;
  helpText: string;
  width: "full" | "half" | "third";
  visible: boolean;
  options: ProductFieldOption[];
}

export interface ProductTypeFormSection {
  id: string;
  title: string;
  description: string;
  fields: ProductTypeField[];
}

export interface ProductTypeFormCategory {
  id: string;
  title: string;
  description: string;
  sections: ProductTypeFormSection[];
}

export interface ProductTypeForm {
  categories: ProductTypeFormCategory[];
}

export interface ProductTypeDocument {
  _id: string;
  _rev?: string;
  type: "product_type";
  id: string;
  name: string;
  slug: string;
  commerceMode: ProductCommerceMode;
  form: ProductTypeForm;
  /** Internal permanent references used to serialize product creation with type mutations. */
  productReferences?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductCoreFieldMetadata {
  label: string;
  rendererId: `core:${ProductCoreFieldType}`;
  valueType: ProductFieldValueType;
  cardinality: "one" | "many";
}

export type ResolvedProductTypeField =
  ProductTypeField & ProductCoreFieldMetadata;
