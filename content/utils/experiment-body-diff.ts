import type { ContentPageDocument } from '../types/content-page'

type Body = ContentPageDocument['body']
type Fields = Record<string, unknown>
type Component = [string, Fields, ...unknown[]]
type Change = { label: string; before: string; after: string }

const isRecord = (value: unknown): value is Fields =>
    value !== null && typeof value === 'object' && !Array.isArray(value)

const isComponent = (value: unknown): value is Component =>
    Array.isArray(value) && typeof value[0] === 'string' && isRecord(value[1])

// Only bound component props contain serialized JSON. Strings in ordinary props and children are literal.
function decodeComponent(value: unknown): unknown {
    if (!Array.isArray(value) || typeof value[0] !== 'string') return value
    const hasProps = isRecord(value[1])
    const props = Object.fromEntries(Object.entries(hasProps ? value[1] : {}).map(([key, prop]) => {
        if (key.startsWith(':') && typeof prop === 'string') {
            try {
                return [key, JSON.parse(prop)]
            } catch {
                // Expressions such as route.path are compared as written.
            }
        }
        return [key, prop]
    }))
    return [value[0], props, ...value.slice(hasProps ? 2 : 1).map(decodeComponent)]
}

function signature(value: unknown): string {
    return JSON.stringify(value, (_key, item) => isRecord(item)
        ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
        : item)
}

function identity(value: unknown, nodes: boolean): string {
    const component = nodes && isComponent(value) ? value : undefined
    const fields = component ? component[1] : value
    const kind = component ? ['component', component[0]] : [Array.isArray(value) ? 'array' : typeof value]
    if (isRecord(fields)) {
        for (const key of ['__builderSectionId', 'id', '_id', 'key']) {
            const id = fields[key]
            if (typeof id === 'number' || (typeof id === 'string' && id.length > 0)) {
                return JSON.stringify([...kind, key, id])
            }
        }
    }
    return JSON.stringify(kind)
}

// Reserve exact matches first. Then pair edited items by ID, or by type and occurrence for older,
// unkeyed documents. Consuming each occurrence once also handles duplicate values.
function matchItems(before: unknown[], after: unknown[], nodes: boolean) {
    const used = new Set<number>()
    const matches = new Array<number>(after.length).fill(-1)
    for (const keyOf of [signature, (value: unknown) => identity(value, nodes)]) {
        const available = new Map<string, number[]>()
        for (let index = before.length - 1; index >= 0; index--) {
            if (used.has(index)) continue
            const key = keyOf(before[index])
            const bucket = available.get(key)
            if (bucket) bucket.push(index)
            else available.set(key, [index])
        }
        after.forEach((value, index) => {
            if (matches[index]! >= 0) return
            const previous = available.get(keyOf(value))?.pop()
            if (previous === undefined) return
            used.add(previous)
            matches[index] = previous
        })
    }
    return { used, matches }
}

const fieldNames: Record<string, string> = {
    p: 'Paragraph', h1: 'Main heading', h2: 'Heading', h3: 'Subheading', a: 'Link',
    img: 'Image', href: 'Link destination', src: 'Source', alt: 'Alternative text',
}

/** Turn a builder field or numbered component into a readable review label. */
export function formatExperimentField(field: string): string {
    const [, raw = field, position] = /^(.*?) \((\d+)\)$/.exec(field) ?? []
    const words = raw.replace(/^:/, '').replace(/[-_]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    const title = Object.hasOwn(fieldNames, raw) ? fieldNames[raw]! : words.charAt(0).toUpperCase() + words.slice(1)
    return position ? title + ' ' + position : title
}

/** Present a whole added item as labeled fields, preserving nested items and literal text. */
function describeValue(value: unknown): string {
    const entries = Array.isArray(value)
        ? value.map((item, index) => ['Item ' + (index + 1), item] as const)
        : isRecord(value) ? Object.entries(value) : null
    if (!entries) return display(value)
    if (!entries.length) return Array.isArray(value) ? 'Empty list' : 'No fields'
    return entries.map(([key, item]) => {
        const details = describeValue(item)
        return formatExperimentField(key) + (typeof item === 'object' && item !== null
            ? '\n  ' + details.replaceAll('\n', '\n  ') : ': ' + details)
    }).join('\n')
}

function display(value: unknown): string {
    if (value === undefined) return '—'
    if (typeof value === 'string') return value || '""'
    return JSON.stringify(value, null, 2)
}

function displayNode(value: unknown): string {
    if (!isComponent(value)) return display(value)
    const lines = [formatExperimentField(value[0])]
    for (const [key, prop] of Object.entries(value[1])) {
        if (key !== '__builderSectionId') lines.push(formatExperimentField(key) + ': ' + describeValue(prop))
    }
    for (const child of value.slice(2)) lines.push(displayNode(child))
    return lines[0] + lines.slice(1).map(line => '\n  ' + line.replaceAll('\n', '\n  ')).join('')
}

function describeEntry(value: unknown, index: number, nodes: boolean): string {
    if (!nodes) return 'Item ' + (index + 1)
    if (isComponent(value)) return value[0] + ' (' + (index + 1) + ')'
    return 'Text ' + (index + 1)
}

const join = (parent: string, name: string) => parent ? parent + ' › ' + name : name

/** Compare minimal page bodies in terms of components, properties, children and array items. */
export function diffExperimentBodies(before: Body, after: Body): Change[] {
    const changes: Change[] = []

    function record(label: string, left: unknown, right: unknown) {
        let a = describeValue(left)
        let b = describeValue(right)
        if (a === b && left !== right) {
            a = JSON.stringify(left) ?? '—'
            b = JSON.stringify(right) ?? '—'
        }
        changes.push({ label, before: a, after: b })
    }

    function fields(left: Fields, right: Fields, path: string, props: boolean) {
        const keys = new Set([...Object.keys(left), ...Object.keys(right)])
        for (const key of keys) {
            const name = props && key.startsWith(':') && !keys.has(key.slice(1)) ? key.slice(1) : key
            const label = join(path, name)
            if (!Object.hasOwn(left, key)) record(label + ' added', undefined, right[key])
            else if (!Object.hasOwn(right, key)) record(label + ' removed', left[key], undefined)
            else compare(left[key], right[key], label)
        }
    }

    function compare(left: unknown, right: unknown, path: string) {
        if (left === right) return
        if (Array.isArray(left) && Array.isArray(right)) sequence(left, right, path, false)
        else if (isRecord(left) && isRecord(right)) fields(left, right, path, false)
        else record(path, left, right)
    }

    function sequence(left: unknown[], right: unknown[], path: string, nodes: boolean) {
        const { used, matches } = matchItems(left, right, nodes)
        const previousOrder = [...used].sort((a, b) => a - b)
        let rank = 0
        right.forEach((value, index) => {
            const label = join(path, describeEntry(value, index, nodes))
            const previous = matches[index] ?? -1
            if (previous < 0) {
                record(label + ' added', undefined, nodes ? displayNode(value) : value)
                return
            }
            if (previousOrder[rank++] !== previous && previous !== index) {
                record(label + ' moved', 'Position ' + (previous + 1), 'Position ' + (index + 1))
            }
            const original = left[previous]
            if (nodes && isComponent(original) && isComponent(value)) {
                fields(original[1], value[1], label, true)
                sequence(original.slice(2), value.slice(2), label, true)
            } else {
                compare(original, value, label)
            }
        })
        left.forEach((value, index) => {
            if (!used.has(index)) {
                const label = join(path, describeEntry(value, index, nodes))
                record(label + ' removed', nodes ? displayNode(value) : value, undefined)
            }
        })
    }

    sequence(before.value.map(decodeComponent), after.value.map(decodeComponent), '', true)
    return changes
}
