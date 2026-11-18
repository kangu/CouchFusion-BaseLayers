const MAX_MINIMARK_DEPTH = 200
const TAG_PATTERN = /^[A-Za-z][A-Za-z0-9_.:-]*$/

/** Returns an error message for an invalid minimark entry list, or null. */
export const validateMinimarkBody = (value: unknown): string | null => {
  const visit = (node: unknown, location: string, depth: number): string | null => {
    if (depth > MAX_MINIMARK_DEPTH) {
      return `Body is nested deeper than ${MAX_MINIMARK_DEPTH} levels`
    }
    if (typeof node === 'string') {
      return null
    }
    if (!Array.isArray(node) || node.length === 0) {
      return `Invalid body node at ${location}: expected [tag, props, ...children] or text`
    }
    const [tag, maybeProps] = node
    if (typeof tag !== 'string' || !TAG_PATTERN.test(tag)) {
      return `Invalid tag at ${location}`
    }
    // `[tag, props?, ...children]`: anything after the tag that is not a props
    // object is a child and must itself be text or an element.
    const hasProps = typeof maybeProps === 'object' && maybeProps !== null && !Array.isArray(maybeProps)
    const childStart = hasProps ? 2 : 1
    for (let index = childStart; index < node.length; index += 1) {
      const error = visit(node[index], `${location}[${index}]`, depth + 1)
      if (error) {
        return error
      }
    }
    return null
  }

  if (!Array.isArray(value)) {
    return 'body.value must be an array'
  }
  for (let index = 0; index < value.length; index += 1) {
    const error = visit(value[index], `value[${index}]`, 1)
    if (error) {
      return error
    }
  }
  return null
}
