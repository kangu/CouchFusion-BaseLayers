import type {
  ProductCoreFieldMetadata,
  ProductCoreFieldType,
  ProductTypeField,
  ProductTypeForm,
  ResolvedProductTypeField,
} from "../types/schema";

export const productCoreFieldMetadata: Record<
  ProductCoreFieldType,
  ProductCoreFieldMetadata
> = {
  text: {
    label: "Text",
    rendererId: "core:text",
    valueType: "string",
    cardinality: "one",
  },
  textarea: {
    label: "Textarea",
    rendererId: "core:textarea",
    valueType: "string",
    cardinality: "one",
  },
  number: {
    label: "Number",
    rendererId: "core:number",
    valueType: "number",
    cardinality: "one",
  },
  boolean: {
    label: "Boolean",
    rendererId: "core:boolean",
    valueType: "boolean",
    cardinality: "one",
  },
  select: {
    label: "Select",
    rendererId: "core:select",
    valueType: "string",
    cardinality: "one",
  },
  multiselect: {
    label: "Multi-select",
    rendererId: "core:multiselect",
    valueType: "string",
    cardinality: "many",
  },
  money: {
    label: "Money",
    rendererId: "core:money",
    valueType: "money",
    cardinality: "one",
  },
  image: {
    label: "Image",
    rendererId: "core:image",
    valueType: "image",
    cardinality: "one",
  },
  sku: {
    label: "SKU",
    rendererId: "core:sku",
    valueType: "string",
    cardinality: "one",
  },
};

const fail = (message: string): never => {
  throw new Error(`INVALID_PRODUCT_TYPE_FORM: ${message}`);
};

export const slugifyProductFieldLabel = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

export const createProductTypeField = (
  fieldType: ProductCoreFieldType,
  sequence: number,
): ProductTypeField => {
  const label = `${productCoreFieldMetadata[fieldType].label} ${sequence}`;
  return {
    id: `field-${sequence}`,
    key: slugifyProductFieldLabel(label),
    label,
    fieldType,
    scope: fieldType === "sku" ? "sku" : "product",
    required: false,
    public: true,
    helpText: "",
    width: "full",
    visible: true,
    options: [],
  };
};

export const flattenProductTypeFields = (
  form: ProductTypeForm,
): ProductTypeField[] =>
  form.categories.flatMap((category) =>
    category.sections.flatMap((section) => section.fields),
  );

export const fieldsForProductScope = (
  form: ProductTypeForm,
  scope: ProductTypeField["scope"],
): ProductTypeField[] =>
  flattenProductTypeFields(form).filter(
    (field) => field.visible && field.scope === scope,
  );

export const resolveProductTypeField = (
  field: ProductTypeField,
): ResolvedProductTypeField => ({
  ...field,
  ...productCoreFieldMetadata[field.fieldType],
});

export const assertValidProductTypeForm = (form: ProductTypeForm): void => {
  if (!form || !Array.isArray(form.categories)) fail("categories are required");

  const categoryIds = new Set<string>();
  const sectionIds = new Set<string>();
  const fieldIds = new Set<string>();
  const fieldKeys = new Set<string>();

  for (const category of form.categories) {
    if (!category.id?.trim()) fail("category id is required");
    if (categoryIds.has(category.id)) {
      fail(`duplicate category id ${category.id}`);
    }
    categoryIds.add(category.id);
    if (typeof category.title !== "string") {
      fail(`category ${category.id} title is required`);
    }
    if (typeof category.description !== "string") {
      fail(`category ${category.id} description is invalid`);
    }
    if (!Array.isArray(category.sections)) {
      fail(`category ${category.id} sections are required`);
    }

    for (const section of category.sections) {
      if (!section.id?.trim()) fail("section id is required");
      if (sectionIds.has(section.id)) {
        fail(`duplicate section id ${section.id}`);
      }
      sectionIds.add(section.id);
      if (typeof section.title !== "string") {
        fail(`section ${section.id} title is required`);
      }
      if (typeof section.description !== "string") {
        fail(`section ${section.id} description is invalid`);
      }
      if (!Array.isArray(section.fields)) {
        fail(`section ${section.id} fields are required`);
      }

      for (const field of section.fields) {
        if (!field.id?.trim()) fail(`field id is required in ${section.id}`);
        if (fieldIds.has(field.id)) fail(`duplicate field id ${field.id}`);
        fieldIds.add(field.id);
        if (!field.key?.trim()) fail(`field ${field.id} key is required`);
        if (fieldKeys.has(field.key)) fail(`duplicate field key ${field.key}`);
        fieldKeys.add(field.key);
        if (!field.label?.trim()) fail(`field ${field.id} label is required`);
        if (!(field.fieldType in productCoreFieldMetadata)) {
          fail(`field ${field.id} has unsupported type ${field.fieldType}`);
        }
        if (field.scope !== "product" && field.scope !== "sku") {
          fail(`field ${field.id} has invalid scope`);
        }
        if (field.fieldType === "sku" && field.scope !== "sku") {
          fail("SKU fields must use sku scope");
        }
        if (!["full", "half", "third"].includes(field.width)) {
          fail(`field ${field.id} has invalid width`);
        }
        if (
          typeof field.required !== "boolean" ||
          typeof field.public !== "boolean" ||
          typeof field.visible !== "boolean"
        ) {
          fail(`field ${field.id} flags are invalid`);
        }
        if (typeof field.helpText !== "string") {
          fail(`field ${field.id} help text is invalid`);
        }
        if (!Array.isArray(field.options)) {
          fail(`field ${field.id} options are invalid`);
        }
        if (
          field.fieldType !== "select" &&
          field.fieldType !== "multiselect" &&
          field.options.length > 0
        ) {
          fail(`${field.fieldType} fields cannot define options`);
        }

        const optionValues = new Set<string>();
        for (const option of field.options) {
          if (!option.label?.trim() || typeof option.value !== "string") {
            fail(`field ${field.id} has an invalid option`);
          }
          if (optionValues.has(option.value)) {
            fail(`field ${field.id} has duplicate option ${option.value}`);
          }
          optionValues.add(option.value);
        }
      }
    }
  }
};
