import type {
  ProductCoreFieldType,
  ProductTypeField,
  ProductTypeForm,
} from "../types/schema";
import { createProductTypeField } from "./product-type-fields";

export const cloneProductTypeForm = (
  form: ProductTypeForm,
): ProductTypeForm => JSON.parse(JSON.stringify(form)) as ProductTypeForm;

export const listProductTypeFieldIds = (
  form: ProductTypeForm,
): string[] =>
  form.categories.flatMap((category) =>
    category.sections.flatMap((section) =>
      section.fields.map((field) => field.id),
    ),
  );

const nextFieldSequence = (form: ProductTypeForm): number => {
  const ids = new Set(listProductTypeFieldIds(form));
  let sequence = 1;
  while (ids.has(`field-${sequence}`)) sequence += 1;
  return sequence;
};

export const addProductTypeField = (
  form: ProductTypeForm,
  sectionId: string,
  fieldType: ProductCoreFieldType,
): ProductTypeForm => {
  const draft = cloneProductTypeForm(form);
  const field = createProductTypeField(fieldType, nextFieldSequence(form));

  for (const category of draft.categories) {
    const section = category.sections.find((item) => item.id === sectionId);
    if (section) {
      section.fields.push(field);
      return draft;
    }
  }
  throw new Error(`SECTION_NOT_FOUND: ${sectionId}`);
};

export const updateProductTypeField = (
  form: ProductTypeForm,
  field: ProductTypeField,
): ProductTypeForm => {
  const draft = cloneProductTypeForm(form);
  for (const category of draft.categories) {
    for (const section of category.sections) {
      const index = section.fields.findIndex((item) => item.id === field.id);
      if (index >= 0) {
        section.fields[index] = JSON.parse(
          JSON.stringify(field),
        ) as ProductTypeField;
        return draft;
      }
    }
  }
  throw new Error(`FIELD_NOT_FOUND: ${field.id}`);
};

export const removeProductTypeField = (
  form: ProductTypeForm,
  fieldId: string,
): ProductTypeForm => {
  const draft = cloneProductTypeForm(form);
  for (const category of draft.categories) {
    for (const section of category.sections) {
      const index = section.fields.findIndex((item) => item.id === fieldId);
      if (index >= 0) {
        section.fields.splice(index, 1);
        return draft;
      }
    }
  }
  throw new Error(`FIELD_NOT_FOUND: ${fieldId}`);
};

export const moveProductTypeField = (
  form: ProductTypeForm,
  fieldId: string,
  delta: number,
): ProductTypeForm => {
  const draft = cloneProductTypeForm(form);
  for (const category of draft.categories) {
    for (const section of category.sections) {
      const index = section.fields.findIndex((item) => item.id === fieldId);
      if (index < 0) continue;
      const target = index + delta;
      if (target < 0 || target >= section.fields.length) return draft;
      const [field] = section.fields.splice(index, 1);
      section.fields.splice(target, 0, field!);
      return draft;
    }
  }
  throw new Error(`FIELD_NOT_FOUND: ${fieldId}`);
};

export const moveProductTypeFieldToSection = (
  form: ProductTypeForm,
  fieldId: string,
  targetSectionId: string,
): ProductTypeForm => {
  const draft = cloneProductTypeForm(form);
  let field: ProductTypeField | undefined;
  let sourceSectionId: string | undefined;
  let targetFound = false;

  for (const category of draft.categories) {
    for (const section of category.sections) {
      if (section.id === targetSectionId) targetFound = true;
      const index = section.fields.findIndex((item) => item.id === fieldId);
      if (index >= 0) {
        field = section.fields.splice(index, 1)[0];
        sourceSectionId = section.id;
      }
    }
  }

  if (!field) throw new Error(`FIELD_NOT_FOUND: ${fieldId}`);
  if (!targetFound) throw new Error(`SECTION_NOT_FOUND: ${targetSectionId}`);

  for (const category of draft.categories) {
    const target = category.sections.find(
      (section) => section.id === targetSectionId,
    );
    if (target) {
      if (sourceSectionId === targetSectionId) {
        target.fields.push(field);
      } else {
        target.fields.push(field);
      }
      return draft;
    }
  }
  return draft;
};
