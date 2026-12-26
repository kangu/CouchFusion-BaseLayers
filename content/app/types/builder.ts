export type BuilderValuePrimitive = string | number | boolean;
export type BuilderSelectOptionValue = BuilderValuePrimitive;

export type BuilderValue =
  | BuilderValuePrimitive
  | BuilderValuePrimitive[]
  | Record<string, any>
  | Array<Record<string, any>>;

export type ComponentFieldType =
  | 'text'
  | 'textarea'
  | 'boolean'
  | 'select'
  | 'json'
  | 'jsonarray'
  | 'jsonobject'
  | 'stringarray'
  | 'number';

export interface ComponentFieldUiConfig {
  component?: string;
  widget?: string;
  remoteOptions?: {
    url: string;
    itemsPath?: string;
    labelPath: string;
    valuePath: string;
  };
  [key: string]: unknown;
}

export interface ComponentSelectOption {
  label: string;
  value: BuilderSelectOptionValue;
}

export interface ComponentArrayItemFieldBase {
  key: string;
  label: string;
  description?: string;
  localized?: boolean;
  ui?: ComponentFieldUiConfig;
  default?: BuilderValue;
  options?: ComponentSelectOption[];
}

export interface ComponentArrayPrimitiveField extends ComponentArrayItemFieldBase {
  type: Exclude<ComponentFieldType, 'jsonarray' | 'stringarray' | 'select' | 'jsonobject'>;
}

export interface ComponentArraySelectField extends ComponentArrayItemFieldBase {
  type: 'select';
  options: ComponentSelectOption[];
}

export interface ComponentArrayNestedField extends ComponentArrayItemFieldBase {
  type: 'jsonarray';
  items: ComponentArrayItemField[];
}

export interface ComponentArrayPrimitiveListField extends ComponentArrayItemFieldBase {
  type: 'stringarray';
}

export interface ComponentArrayObjectField extends ComponentArrayItemFieldBase {
  type: 'jsonobject';
  fields?: ComponentArrayItemField[];
}

export type ComponentArrayItemField =
  | ComponentArrayPrimitiveField
  | ComponentArraySelectField
  | ComponentArrayNestedField
  | ComponentArrayPrimitiveListField
  | ComponentArrayObjectField;

export type ComponentObjectField = ComponentArrayItemField;

export interface ComponentPropSchema {
  key: string;
  label: string;
  type: ComponentFieldType;
  localized?: boolean;
  required?: boolean;
  placeholder?: string;
  options?: ComponentSelectOption[];
  description?: string;
  default?: BuilderValue;
  items?: ComponentArrayItemField[];
  elementType?: 'string' | 'number' | 'boolean';
  ui?: ComponentFieldUiConfig;
  fields?: ComponentObjectField[];
}

export interface ComponentSlotSchema {
  name: string;
  label: string;
}

export type ComponentFlowItem =
  | { type: 'prop'; key: string }
  | { type: 'slot'; name: string };

export interface ComponentDefinition {
  id: string; // used internally by registry
  label: string; // display name in UI
  category?: string;
  description?: string;
  lastUpdatedAt?: string;
  icon?: string;
  previewComponentId?: string;
  previewProps?: Record<string, BuilderValue>;
  props?: ComponentPropSchema[];
  slots?: ComponentSlotSchema[];
  flow?: ComponentFlowItem[];
  allowChildren?: boolean;
  childHint?: string;
  previewSections?: Array<{ id: string; label: string }>;
}

export type BuilderMarginBreakpoint = 'base' | 'sm' | 'md' | 'lg' | 'xl';

export interface BuilderResponsiveMargin {
  base?: string;
  sm?: string;
  md?: string;
  lg?: string;
  xl?: string;
}

export interface BuilderNodeMargins {
  top?: BuilderResponsiveMargin;
  right?: BuilderResponsiveMargin;
  bottom?: BuilderResponsiveMargin;
  left?: BuilderResponsiveMargin;
}

export type BuilderNodeChild = BuilderNode | BuilderTextNode;

export interface BuilderNode {
  uid: string; // unique per node instance
  type: 'component';
  component: string; // from ComponentDefinition.id
  props: Record<string, BuilderValue>;
  children: BuilderNodeChild[];
  margins?: BuilderNodeMargins;
}

export interface BuilderTextNode {
  uid: string;
  type: 'text';
  value: string;
}

export type BuilderTree = Array<BuilderNodeChild>;

export interface ComponentRegistry {
  lookup: Record<string, ComponentDefinition>;
  list: ComponentDefinition[];
}
