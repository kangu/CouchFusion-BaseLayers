import type {
  BuilderNode,
  BuilderNodeChild,
  BuilderNodeMargins,
  BuilderMarginBreakpoint,
  BuilderResponsiveMargin,
  BuilderTextNode,
  BuilderTree,
  ComponentDefinition
} from '~/types/builder'
import type { ContentPagePublicationState } from '#content/types/content-page'
import { normalizeSeoVideoFields } from '#content/utils/page-documents'

export type MinimalContentNode = [string, Record<string, any>, ...MinimalContentEntry[]]
export type MinimalContentEntry = MinimalContentNode | [string] | string

export type SpacingPresetId = 'none' | 'tight' | 'cozy' | 'roomy'

export interface PageConfigInput {
  /** Existing persistence identifier, retained while editing an existing page. */
  id?: string
  path: string
  title: string
  seoTitle: string
  seoDescription: string
  seoImage?: string | null
  seoVideo?: string | null
  seoVideoWidth?: number | null
  seoVideoHeight?: number | null
  seoVideoType?: string | null
  navigation: boolean
  extension: string
  meta?: Record<string, any>
  /** Publication state retained while editing an existing page. */
  publicationState?: ContentPagePublicationState
}

export interface MinimalContentDocument extends Record<string, unknown> {
  createdAt?: string
  updatedAt?: string
  id: string
  title: string
  layout?: {
    spacing?: SpacingPresetId
  }
  body: {
    type: 'minimal'
    value: MinimalContentEntry[]
  }
  extension: string
  meta: Record<string, any>
  navigation: boolean
  publicationState?: ContentPagePublicationState
  path: string
  seo: {
    title: string
    description: string
    image?: string | null
    video?: string | null
    videoWidth?: number | null
    videoHeight?: number | null
    videoType?: string | null
  }
  stem: string
}

const isTextNode = (node: BuilderNodeChild): node is BuilderTextNode => node.type === 'text'
const isComponentNode = (node: BuilderNodeChild): node is BuilderNode => node.type === 'component'

const PARAGRAPH_COMPONENT_ID = 'p'
const PARAGRAPH_ALIGN_VALUES = ['left', 'center', 'right'] as const
type ParagraphAlignment = typeof PARAGRAPH_ALIGN_VALUES[number]
const DEFAULT_PARAGRAPH_ALIGN: ParagraphAlignment = 'left'

const isPlainObject = (value: unknown): value is Record<string, any> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const normaliseParagraphAlign = (value: unknown): ParagraphAlignment | null => {
  if (typeof value !== 'string') {
    return null
  }
  const normalized = value.trim().toLowerCase()
  return PARAGRAPH_ALIGN_VALUES.includes(normalized as ParagraphAlignment)
    ? (normalized as ParagraphAlignment)
    : null
}

const resolveParagraphAlign = (value: unknown): ParagraphAlignment => {
  return normaliseParagraphAlign(value) ?? DEFAULT_PARAGRAPH_ALIGN
}

const stripTextAlignStyle = (style: unknown): unknown => {
  if (typeof style === 'string') {
    const filtered = style
      .split(';')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0 && !entry.toLowerCase().startsWith('text-align'))

    if (filtered.length === 0) {
      return undefined
    }

    return filtered.join('; ')
  }

  if (isPlainObject(style)) {
    const cleaned: Record<string, any> = {}

    for (const [key, value] of Object.entries(style)) {
      if (key === 'textAlign' || key === 'text-align') {
        continue
      }
      cleaned[key] = value
    }

    return Object.keys(cleaned).length > 0 ? cleaned : undefined
  }

  return style
}

const appendTextAlignStyle = (style: unknown, align: Exclude<ParagraphAlignment, 'left'>): unknown => {
  if (isPlainObject(style)) {
    return {
      ...style,
      textAlign: align
    }
  }

  const base =
    typeof style === 'string' && style.trim().length > 0
      ? style.trim().replace(/;+$/, '')
      : ''

  const declaration = `text-align:${align}`

  return base.length > 0 ? `${base}; ${declaration}` : declaration
}

const normalizeComponentId = (component: string): string => {
  if (!component) {
    return component
  }

  if (/^[A-Z]/.test(component)) {
    return component
  }

  if (component.includes('-')) {
    return component
  }

  return component
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
}

const parseBoundBuilderPropValue = (value: unknown): unknown => {
  if (typeof value !== 'string') {
    return value
  }

  const trimmed = value.trim()
  if (!trimmed || trimmed === 'undefined') {
    return undefined
  }

  const first = trimmed[0]
  const looksLikeJson =
    first === '{' ||
    first === '[' ||
    first === '"' ||
    trimmed === 'true' ||
    trimmed === 'false' ||
    trimmed === 'null' ||
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed)

  if (!looksLikeJson) {
    return value
  }

  try {
    return JSON.parse(trimmed)
  } catch {
    return value
  }
}

const JSON_STRING_PROP_TYPES = new Set<string>(['stringarray', 'jsonarray', 'jsonobject'])

/**
 * Key under which the builder saves a prop: lists and objects are JSON strings
 * under `:key`, every other type is a plain value under `key`.
 */
export const builderPropStorageKey = (key: string, type: string): string =>
  JSON_STRING_PROP_TYPES.has(type) ? `:${key}` : key

const cloneDefaultValue = <T>(value: T): T => {
  if (value === null || typeof value !== 'object') {
    return value
  }
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

/**
 * Fills a component's registry defaults into the props a stored block does not
 * carry, encoded the way the builder saves them (see `builderPropStorageKey`).
 *
 * A block stored as `[id, {}]` renders its component defaults on the public
 * page. Filling the same defaults into the builder node when a page loads makes
 * the node editor and the inline preview show what the public page shows, and
 * the next save stores them exactly like a newly added block. Props the
 * document contains, under either key, are left untouched, including empty
 * values; props without a registry default stay missing, so the component
 * keeps its own default.
 */
export const applyBuilderPropDefaults = (
  component: string,
  props: Record<string, unknown>,
  definitionLookup: Record<string, ComponentDefinition>
): Record<string, unknown> => {
  const definition = definitionLookup[component]
  if (!definition?.props?.length) {
    return props
  }

  for (const schema of definition.props) {
    if (schema.default === undefined) {
      continue
    }
    const storageKey = builderPropStorageKey(schema.key, schema.type)
    if (props[schema.key] !== undefined || props[storageKey] !== undefined) {
      continue
    }
    props[storageKey] = JSON_STRING_PROP_TYPES.has(schema.type)
      ? (typeof schema.default === 'string' ? schema.default : JSON.stringify(schema.default))
      : cloneDefaultValue(schema.default)
  }

  return props
}

/**
 * Brings stored list and JSON props into the shape the node editor edits:
 * `json` strings are parsed, `jsonarray`/`stringarray` values become JSON
 * strings under `:key`. A list the document does not contain stays missing
 * (it used to become "[]", which emptied the preview and was saved over the
 * component default); a stored value that is not a list still becomes "[]".
 */
export const normalizeBuilderJsonProps = (
  component: string,
  props: Record<string, unknown>,
  definitionLookup: Record<string, ComponentDefinition>
): Record<string, unknown> => {
  const definition = definitionLookup[component]
  if (!definition?.props?.length) {
    return props
  }

  for (const schema of definition.props) {
    const storageKey =
      schema.type === 'stringarray' || schema.type === 'jsonarray'
        ? `:${schema.key}`
        : schema.key
    const rawValue = props[schema.key] ?? props[storageKey]

    if (schema.type === 'json') {
      if (typeof rawValue === 'string') {
        const trimmed = rawValue.trim()

        if (!trimmed) {
          props[schema.key] = []
          continue
        }

        try {
          props[schema.key] = JSON.parse(trimmed)
        } catch (error) {
          console.warn(
            `Failed to parse JSON prop "${schema.key}" for component ${component}:`,
            error
          )
          // Keep original string so the editor can surface it for correction.
        }
      }
    }

    if (schema.type === 'jsonarray' || schema.type === 'stringarray') {
      let serialized: string | undefined
      if (typeof rawValue === 'string') {
        serialized = rawValue
      } else if (Array.isArray(rawValue)) {
        serialized = JSON.stringify(
          schema.type === 'stringarray'
            ? rawValue.map((entry) => String(entry ?? ''))
            : rawValue
        )
      }

      const isStored = schema.key in props || storageKey in props
      if (serialized !== undefined) {
        props[storageKey] = serialized
      } else if (isStored && props[storageKey] === undefined) {
        props[storageKey] = '[]'
      }

      if (storageKey !== schema.key) {
        delete props[schema.key]
      }
    }
  }

  return props
}

/**
 * Converts Vue-style bound keys into the canonical prop keys used by the
 * builder editor while preserving colon-prefixed JSON storage keys.
 */
export const normalizeBuilderComponentProps = (
  component: string,
  props: Record<string, unknown>,
  definitionLookup: Record<string, ComponentDefinition>
): Record<string, unknown> => {
  const definition = definitionLookup[component]
  if (!definition?.props?.length) {
    return props
  }

  for (const schema of definition.props) {
    const storageKey = builderPropStorageKey(schema.key, schema.type)
    const boundKey = `:${schema.key}`

    if (boundKey === storageKey || !(boundKey in props)) {
      continue
    }

    if (!(schema.key in props)) {
      props[schema.key] = parseBoundBuilderPropValue(props[boundKey])
    }
    delete props[boundKey]
  }

  return props
}

const serializeProps = (node: BuilderNode, componentName: string): Record<string, any> => {
  const props: Record<string, any> = {}

  for (const [key, value] of Object.entries(node.props || {})) {
    if (value === undefined) {
      continue
    }

    if (componentName === 'template' && key === 'slot') {
      const slotName = typeof value === 'string' ? value.trim() : ''
      if (!slotName) {
        props[key] = ''
        continue
      }
      props[`v-slot:${slotName}`] = ''
      continue
    }

    if (componentName === PARAGRAPH_COMPONENT_ID && key === 'align') {
      continue
    }

    props[key] = value
  }

  if (componentName === PARAGRAPH_COMPONENT_ID) {
    const align = resolveParagraphAlign(node.props?.align)
    let styleValue = stripTextAlignStyle(props.style)

    if (align !== DEFAULT_PARAGRAPH_ALIGN) {
      styleValue = appendTextAlignStyle(styleValue, align)
    }

    if (styleValue === undefined || (typeof styleValue === 'string' && styleValue.trim().length === 0)) {
      delete props.style
    } else {
      props.style = styleValue
    }
  }

  return props
}

const isActiveMargin = (value?: string) => Boolean(value && value !== '0' && value !== 'none')

const breakpoints: Array<{ key: BuilderMarginBreakpoint; prefix: string }> = [
  { key: 'base', prefix: '' },
  { key: 'sm', prefix: 'sm:' },
  { key: 'md', prefix: 'md:' },
  { key: 'lg', prefix: 'lg:' },
  { key: 'xl', prefix: 'xl:' }
]

const hasMargins = (margins?: BuilderNodeMargins): boolean => {
  if (!margins) {
    return false
  }
  const sides: Array<keyof BuilderNodeMargins> = ['top', 'right', 'bottom', 'left']
  return sides.some((side) => {
    const config = margins[side]
    return breakpoints.some((bp) => isActiveMargin(config?.[bp.key]))
  })
}

const buildMarginClasses = (margins?: BuilderNodeMargins): string[] => {
  if (!hasMargins(margins)) {
    return []
  }
  const classes: string[] = []

  const addClassesForSide = (config: BuilderResponsiveMargin | undefined, axis: 'pt' | 'pr' | 'pb' | 'pl') => {
    for (const { key, prefix } of breakpoints) {
      const value = config?.[key]
      if (isActiveMargin(value)) {
        const utility = `${axis}-${value}`
        classes.push(prefix ? `${prefix}${utility}` : utility)
      }
    }
  }

  addClassesForSide(margins?.top, 'pt')
  addClassesForSide(margins?.right, 'pr')
  addClassesForSide(margins?.bottom, 'pb')
  addClassesForSide(margins?.left, 'pl')

  return classes
}

const parseMarginClasses = (className: string): BuilderNodeMargins | null => {
  if (!className) {
    return null
  }
  const margins: BuilderNodeMargins = {}
  const prefixMap: Record<string, BuilderMarginBreakpoint> = {
    sm: 'sm',
    md: 'md',
    lg: 'lg',
    xl: 'xl'
  }

  for (const token of className.split(/\s+/)) {
    if (!token) {
      continue
    }
    const segments = token.split(':')
    const utility = segments.pop()
    if (!utility) {
      continue
    }
    const breakpointPrefix = segments.pop() ?? 'base'
    const breakpointKey = breakpointPrefix === 'base' ? 'base' : prefixMap[breakpointPrefix]
    if (!breakpointKey) {
      continue
    }
    const [axis, value] = utility.split('-')
    if (!value || !isActiveMargin(value)) {
      continue
    }
    let side: keyof BuilderNodeMargins | null = null
    if (axis === 'pt') {
      side = 'top'
    } else if (axis === 'pr') {
      side = 'right'
    } else if (axis === 'pb') {
      side = 'bottom'
    } else if (axis === 'pl') {
      side = 'left'
    }
    if (!side) {
      continue
    }
    if (!margins[side]) {
      margins[side] = {}
    }
    margins[side]![breakpointKey] = value
  }

  return hasMargins(margins) ? margins : null
}

const serializeChildren = (nodes: BuilderNodeChild[]): MinimalContentEntry[] => {
  return nodes
    .map((child) => serializeNode(child))
    .filter((child): child is MinimalContentEntry => Boolean(child))
}

interface SerializeOptions {
  annotateBuilderUids?: boolean;
  builderUidAttr?: string;
  globalAliasIds?: string[] | Set<string>;
}

const BUILDER_SECTION_ID_PROP = '__builderSectionId'
const BUILDER_SECTION_ATTR = 'data-section-id'

const defaultSerializeOptions: Required<SerializeOptions> = {
  annotateBuilderUids: false,
  builderUidAttr: 'data-builder-uid',
  globalAliasIds: []
};

const isGlobalAliasComponent = (
  componentName: string,
  options: SerializeOptions
): boolean => {
  const aliases = options.globalAliasIds
  if (!aliases) {
    return false
  }
  if (aliases instanceof Set) {
    return aliases.has(componentName)
  }
  if (Array.isArray(aliases)) {
    return aliases.includes(componentName)
  }
  return false
}

const serializeChildrenWithOptions = (
  nodes: BuilderNodeChild[],
  options: SerializeOptions = defaultSerializeOptions
): MinimalContentEntry[] => {
  return nodes
    .map((child) => serializeNode(child, options))
    .filter((child): child is MinimalContentEntry => child !== null)
};

export const serializeNode = (
  node: BuilderNodeChild,
  options: SerializeOptions = defaultSerializeOptions
): MinimalContentEntry | null => {
  if (isTextNode(node)) {
    return node.value
  }

  if (!isComponentNode(node)) {
    return null
  }

  const resolvedOptions = { ...defaultSerializeOptions, ...options }

  const componentName = normalizeComponentId(node.component)
  const isGlobalAlias = isGlobalAliasComponent(componentName, resolvedOptions)
  const props = isGlobalAlias
    ? Object.fromEntries(
        Object.entries(node.props || {}).filter(([key]) => key.startsWith('__builder') || key.startsWith('__content'))
      )
    : serializeProps(node, componentName)

  if (resolvedOptions.annotateBuilderUids && node.uid) {
    props[resolvedOptions.builderUidAttr] = node.uid
    const sectionId = node.props?.[BUILDER_SECTION_ID_PROP]
    if (typeof sectionId === 'string' && sectionId.trim()) {
      props[BUILDER_SECTION_ATTR] = sectionId.trim()
    }
  }

  const children = serializeChildrenWithOptions(node.children, resolvedOptions)
  const hasProps = Object.keys(props).length > 0
  const shouldUseBareGlobalAlias =
    !hasProps && children.length === 0 && /^[A-Z]/.test(componentName)

  const baseEntry: MinimalContentEntry = shouldUseBareGlobalAlias
    ? [componentName]
    : (
        children.length > 0
          ? [componentName, hasProps ? props : {}, ...children]
          : [componentName, hasProps ? props : {}]
      )

  if (!hasMargins(node.margins)) {
    return baseEntry
  }

  const marginClasses = buildMarginClasses(node.margins)
  const wrapperProps = marginClasses.length ? { class: marginClasses.join(' ') } : {}

  return ['content-margin-wrapper', wrapperProps, baseEntry]
}

export const serializeTree = (
  tree: BuilderTree,
  options: SerializeOptions = defaultSerializeOptions
): MinimalContentEntry[] => {
  return tree
    .map((node) => serializeNode(node, options))
    .filter((node): node is MinimalContentEntry => node !== null)
}

const normalizePath = (path: string): string => {
  const trimmed = (path || '/').trim()
  if (!trimmed) {
    return '/'
  }
  let normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1)
  }
  return normalized || '/'
}

const pathToIdSegment = (path: string): string => {
  const normalized = normalizePath(path)
  if (normalized === '/') {
    return 'index'
  }
  return normalized.replace(/^\//, '')
}

const pathToStem = (path: string): string => {
  const segment = pathToIdSegment(path)
  const parts = segment.split('/')
  const tail = parts[parts.length - 1]
  return tail || 'index'
}

export const createDocumentFromTree = (
  tree: BuilderTree,
  config: PageConfigInput,
  layout?: MinimalContentDocument['layout'],
  options: SerializeOptions = defaultSerializeOptions
): MinimalContentDocument => {
  const normalizedPath = normalizePath(config.path)
  const idSegment = pathToIdSegment(normalizedPath)

  return {
    id: config.id || `content/${idSegment}`,
    title: config.title,
    ...(layout ? { layout } : {}),
    body: {
      type: 'minimal',
      value: serializeTree(tree, options)
    },
    extension: config.extension,
    meta: config.meta ?? {},
    navigation: config.navigation,
    ...(config.publicationState ? { publicationState: config.publicationState } : {}),
    path: normalizedPath,
    seo: {
      title: config.seoTitle,
      description: config.seoDescription,
      image: config.seoImage?.trim() || null,
      ...normalizeSeoVideoFields({
        video: config.seoVideo,
        videoWidth: config.seoVideoWidth,
        videoHeight: config.seoVideoHeight,
        videoType: config.seoVideoType
      })
    },
    stem: pathToStem(normalizedPath)
  }
}
