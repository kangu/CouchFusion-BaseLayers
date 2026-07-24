import type {
  ProductCoreFieldType,
  ProductTypeDocument,
  ProductTypeField,
  ProductTypeForm,
} from "../../app/types/schema";
import { createProductTypeField } from "../../app/utils/product-type-fields";

export const embeddedField = (
  id: string,
  fieldType: ProductCoreFieldType = "text",
  patch: Partial<ProductTypeField> = {},
): ProductTypeField => ({
  ...createProductTypeField(fieldType, 1),
  id,
  key: id.replaceAll("-", "_"),
  label: id,
  ...patch,
});

export const embeddedForm = (
  fields: ProductTypeField[] = [],
): ProductTypeForm => ({
  categories: [
    {
      id: "details",
      title: "Details",
      description: "",
      sections: [
        {
          id: "main",
          title: "Main",
          description: "",
          fields,
        },
      ],
    },
  ],
});

export const embeddedProductType = (
  patch: Partial<ProductTypeDocument> = {},
): ProductTypeDocument => ({
  _id: "product_type:default",
  _rev: "1-type",
  type: "product_type",
  id: "default",
  name: "Default",
  slug: "default",
  commerceMode: "simple",
  form: embeddedForm(),
  productReferences: [],
  createdAt: "2026-07-24T00:00:00.000Z",
  updatedAt: "2026-07-24T00:00:00.000Z",
  ...patch,
});
