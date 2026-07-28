# Simplified section and field creation

**Completed:** 2026-07-28  
**Branch:** `products-layer`

## Result

The Product Type editor now presents sections as minimal titled containers.
Section guidance descriptions have been removed from the active Product Type
contract, builder, validation, migration output, runtime product forms, and
current authoring guidance.

Adding a field no longer requires an up-front core-type choice. Every section
has one **Add field** button, which creates a Text field immediately. The
administrator can then change its type in the field card, where the complete
nine-type picker remains available.

The Products-specific orange focus helper was also removed. The shared
`--pa-focus` token, control box-shadow rule, and parent-label focus rule no
longer wrap focused form controls. Native focus behavior and compact select
picker option states remain intact.

## Contract

The active section shape is:

```ts
interface ProductTypeFormSection {
  id: string;
  title: string;
  fields: ProductTypeField[];
}
```

This is a clean break. The Products layer does not migrate or preserve old
section description values when a Product Type is edited and saved.

## Verification

- Focused Product Type contract, runtime editor, and migration tests passed.
- Focused builder tests passed, including one-click Text creation.
- Products admin visual-system tests passed without the custom focus helper.
- `bunx vitest --config vitest.config.ts products/tests orders/tests`
  completed with 36 test files and 166 tests passing.
- The composed Nuxt consumer production build completed inside that suite.
- `git diff --check` passed.
- Active Products source contains no optional section guidance, section
  description consumption, section-level field-type picker, `--pa-focus`
  token, or parent-label focus helper.
