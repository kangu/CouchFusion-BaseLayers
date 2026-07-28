# Simplified Section and Field Add Design

## Goal

Reduce visual and conceptual overhead in the Product Type editor by removing
section guidance, making field creation a single action, and removing the
Products-specific focus helper ring.

## Product Type contract

`ProductTypeFormSection` contains only:

```ts
interface ProductTypeFormSection {
  id: string;
  title: string;
  fields: ProductTypeField[];
}
```

Section descriptions are removed from the active contract, validation,
builder, migration scaffold, test fixtures, and rendered product forms.
Existing documents that still contain a `description` property may be read by
JavaScript structurally, but the Products layer ignores the property and does
not preserve or render it when a type is edited and saved.

## Section editor

The section card keeps its title, field count, movement actions, remove action,
field cards, and Add field action. The optional guidance input is removed.

The Add field area contains one `Add field` button. Clicking it creates a Text
field immediately. The new field card already exposes the core field type
picker, so the administrator can change the type after creation without making
an up-front choice.

Readonly builders keep the Add field button disabled.

## Focus styling

Remove the `--pa-focus` token and the shared Products rules that add a
box-shadow to focused controls and their parent labels. Native focus behavior
is left intact; the layer no longer draws an additional orange outer helper
ring.

The select picker option state styling is not part of this helper and remains
unchanged.

## Verification

- Component tests prove Add field creates a Text field without a section-level
  type picker.
- Contract tests prove sections validate without descriptions.
- Runtime tests prove product forms no longer render section descriptions.
- Migration tests prove newly generated Product Types contain no section
  descriptions.
- Visual-system tests prove the custom focus token and parent-label focus rule
  are absent.
- Run the complete Products test suite and a consuming-app production build.

