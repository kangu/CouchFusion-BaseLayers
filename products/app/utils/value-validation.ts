import type {
  ProductFieldDefinitionDocument,
  ProductFieldPlacementScope,
  ProductFieldValueType,
} from "../types/schema";

export type ProductValidationIssueCode =
  | "REQUIRED"
  | "INVALID_FIELD_VALUE"
  | "INVALID_SCOPE"
  | "INVALID_OPTION"
  | "INVALID_STRUCTURE";

export interface ProductValidationIssue {
  fieldId: string;
  code: ProductValidationIssueCode;
  message: string;
}

export interface ProductValidationResult {
  valid: boolean;
  normalizedValues: Record<string, unknown>;
  unknownValues: Record<string, unknown>;
  issues: ProductValidationIssue[];
}

interface MoneyValue {
  amount: number;
  currency: string;
}

interface ImageValue {
  url: string;
  transforms?: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isMoneyValue = (value: unknown): value is MoneyValue =>
  isRecord(value) &&
  typeof value.amount === "number" &&
  Number.isFinite(value.amount) &&
  typeof value.currency === "string" &&
  value.currency.trim().length > 0;

const isImageValue = (value: unknown): value is ImageValue =>
  isRecord(value) &&
  typeof value.url === "string" &&
  value.url.trim().length > 0 &&
  (value.transforms === undefined ||
    (Array.isArray(value.transforms) &&
      value.transforms.every((transform) => typeof transform === "string")));

const normalizeScalar = (
  valueType: ProductFieldValueType,
  value: unknown,
): { valid: boolean; value?: unknown } => {
  if (valueType === "string") {
    return typeof value === "string"
      ? { valid: true, value }
      : { valid: false };
  }

  if (valueType === "number") {
    if (typeof value === "number" && Number.isFinite(value)) {
      return { valid: true, value };
    }
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return { valid: true, value: parsed };
      }
    }
    return { valid: false };
  }

  if (valueType === "boolean") {
    return typeof value === "boolean"
      ? { valid: true, value }
      : { valid: false };
  }

  if (valueType === "money") {
    return isMoneyValue(value)
      ? {
          valid: true,
          value: { amount: value.amount, currency: value.currency.trim() },
        }
      : { valid: false };
  }

  return isImageValue(value)
    ? {
        valid: true,
        value: {
          url: value.url.trim(),
          ...(value.transforms ? { transforms: [...value.transforms] } : {}),
        },
      }
    : { valid: false };
};

const isEmptyValue = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

const supportsScope = (
  definition: ProductFieldDefinitionDocument,
  scope: ProductFieldPlacementScope,
): boolean => definition.scope === "both" || definition.scope === scope;

const validateOptions = (
  definition: ProductFieldDefinitionDocument,
  values: unknown[],
): boolean => {
  if (definition.options.length === 0) {
    return true;
  }

  const allowed = new Set(definition.options.map((option) => option.value));
  return values.every((value) => allowed.has(value as string | number));
};

export const validateDynamicValues = (
  definitions: ProductFieldDefinitionDocument[],
  values: Record<string, unknown>,
  scope: ProductFieldPlacementScope,
): ProductValidationResult => {
  const normalizedValues: Record<string, unknown> = {};
  const unknownValues: Record<string, unknown> = {};
  const issues: ProductValidationIssue[] = [];
  const definitionsById = new Map(
    definitions.map((definition) => [definition.id, definition]),
  );

  for (const [fieldId, value] of Object.entries(values)) {
    if (!definitionsById.has(fieldId)) {
      unknownValues[fieldId] = value;
    }
  }

  for (const definition of definitions) {
    const explicitValue = values[definition.id];
    const value =
      explicitValue === undefined ? definition.defaultValue : explicitValue;

    if (!supportsScope(definition, scope) && explicitValue !== undefined) {
      issues.push({
        fieldId: definition.id,
        code: "INVALID_SCOPE",
        message: `${definition.label} cannot be stored on ${scope}`,
      });
      continue;
    }

    if (isEmptyValue(value)) {
      if (definition.required) {
        issues.push({
          fieldId: definition.id,
          code: "REQUIRED",
          message: `${definition.label} is required`,
        });
      }
      continue;
    }

    const sourceValues = definition.cardinality === "many" ? value : [value];
    if (!Array.isArray(sourceValues)) {
      issues.push({
        fieldId: definition.id,
        code: "INVALID_FIELD_VALUE",
        message: `${definition.label} must contain a list of values`,
      });
      continue;
    }

    const normalizedItems: unknown[] = [];
    let invalidValue = false;
    for (const item of sourceValues) {
      const normalized = normalizeScalar(definition.valueType, item);
      if (!normalized.valid) {
        invalidValue = true;
        break;
      }
      normalizedItems.push(normalized.value);
    }

    if (invalidValue) {
      issues.push({
        fieldId: definition.id,
        code: "INVALID_FIELD_VALUE",
        message: `${definition.label} has an invalid value`,
      });
      continue;
    }

    if (!validateOptions(definition, normalizedItems)) {
      issues.push({
        fieldId: definition.id,
        code: "INVALID_OPTION",
        message: `${definition.label} contains an unsupported option`,
      });
      continue;
    }

    normalizedValues[definition.id] =
      definition.cardinality === "many"
        ? normalizedItems
        : normalizedItems[0];
  }

  return {
    valid: issues.length === 0,
    normalizedValues,
    unknownValues,
    issues,
  };
};
