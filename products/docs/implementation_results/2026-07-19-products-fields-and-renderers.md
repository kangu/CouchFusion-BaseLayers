# Dynamic product fields and renderer registry

## Scope

Implement Task 2 of the approved products-layer plan: typed dynamic-value validation, a trusted renderer registry, and the bundled core field components.

## TDD cycle

1. Added validation tests and confirmed failure because the validator did not exist.
2. Implemented pure validation and confirmed all validation tests passed.
3. Added renderer-registry tests and confirmed failure because the registry did not exist.
4. Implemented the registry and core components and confirmed the combined products suite passed.

## Implementation summary

- Added field-addressable validation issues for required values, invalid types, invalid scope, and invalid options.
- Preserved unknown/retired values separately instead of deleting them.
- Added default-value application without overwriting explicit input.
- Added scalar and list cardinality validation.
- Added normalized string, number, boolean, money, and image value shapes.
- Added a trusted stable-ID renderer registry that prevents accidental core renderer replacement.
- Added bundled renderers for text, textarea/rich text, number, boolean, select, multiselect, money, image URL/transforms, and SKU code.
- Kept the components controlled through `modelValue` and `update:modelValue`.

## Verification

```bash
bunx vitest --config vitest.config.ts \
  products/tests/database.spec.ts \
  products/tests/value-validation.spec.ts \
  products/tests/renderer-registry.spec.ts
```

Result: 3 files passed, 9 tests passed.
