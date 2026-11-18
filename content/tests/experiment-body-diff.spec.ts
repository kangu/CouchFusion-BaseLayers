import { describe, expect, it } from 'vitest'
import { diffExperimentBodies } from '../utils/experiment-body-diff'

const body = (...value: unknown[]) => ({ type: 'minimal' as const, value })
const cards = (items: unknown[]) => body(['card-list', { ':items': JSON.stringify(items) }])

describe('experiment body comparison', () => {
    it('reviews a field inside an object inside an array, alongside a newly added component', () => {
        const before = cards([{ action: { label: 'Read more', href: '/guide' } }])
        const after = cards([{ action: { label: 'Read guide', href: '/guide' } }])
        after.value.push(['testimonial', { quote: 'Friendly service' }])
        expect(diffExperimentBodies(before, after)).toEqual([
            { label: 'card-list (1) › items › Item 1 › action › label', before: 'Read more', after: 'Read guide' },
            { label: 'testimonial (2) added', before: '—', after: 'Testimonial\n  Quote: Friendly service' },
        ])
    })

    it('matches unchanged unkeyed array items across an insertion and a removal', () => {
        const before = cards([{ name: 'A' }, { name: 'B' }, { name: 'C' }])
        const after = cards([{ name: 'A' }, { name: 'X' }, { name: 'B' }, { name: 'C' }])
        expect(diffExperimentBodies(before, after)).toEqual([
            { label: 'card-list (1) › items › Item 2 added', before: '—', after: 'Name: X' },
        ])
        expect(diffExperimentBodies(after, before)).toEqual([
            { label: 'card-list (1) › items › Item 2 removed', before: 'Name: X', after: '—' },
        ])
    })

    it('understands empty aliases and child-first minimal nodes with omitted props', () => {
        const before = body(['p', 'Old'])
        const after = body(['p', {}, 'New'], ['GlobalAlias'])
        expect(diffExperimentBodies(before, after)).toEqual([
            { label: 'p (1) › Text 1', before: 'Old', after: 'New' },
            { label: 'GlobalAlias (2) added', before: '—', after: 'Global Alias' },
        ])
        expect(diffExperimentBodies(body(['p', ['strong', 'Hi']]), body(['p', {}, ['strong', {}, 'Hi']]))).toEqual([])
    })

    it('reports movement and edits of repeated components by section identity', () => {
        const section = (id: string, text: string) => ['section', { __builderSectionId: id }, ['p', {}, text]]
        const before = body(section('a', 'First'), section('b', 'Second'))
        const after = body(section('b', 'New second'), section('a', 'First'))
        const changes = diffExperimentBodies(before, after)
        expect(changes.some(change => /order|moved/i.test(change.label))).toBe(true)
        expect(changes).toContainEqual({
            label: 'section (1) › p (1) › Text 1', before: 'Second', after: 'New second',
        })
        expect(changes.some(change => /added|removed/.test(change.label))).toBe(false)
    })

    it('compares edited array items by id even when every item changes and their order is reversed', () => {
        const before = cards([{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }])
        const after = cards([{ id: 'b', title: 'Bee' }, { id: 'a', title: 'Ay' }])
        const changes = diffExperimentBodies(before, after)
        expect(changes).toContainEqual({ label: 'card-list (1) › items › Item 1 › title', before: 'B', after: 'Bee' })
        expect(changes).toContainEqual({ label: 'card-list (1) › items › Item 2 › title', before: 'A', after: 'Ay' })
        expect(changes.some(change => /order|moved/i.test(change.label))).toBe(true)
    })

    it('keeps duplicate entries and does not confuse moved array data with AST nodes', () => {
        const before = cards(['same', 'same', ['tag', { title: 'A' }]])
        const after = cards([['tag', { title: 'B' }], 'same'])
        const changes = diffExperimentBodies(before, after)
        expect(changes.filter(change => change.label.endsWith('removed'))).toHaveLength(1)
        expect(changes).toContainEqual({ label: 'card-list (1) › items › Item 1 › Item 2 › title', before: 'A', after: 'B' })
    })

    it('ignores JSON formatting and object key order, preserving literal and invalid expression edits', () => {
        const before = body(['widget', { ':options': '{"b":1,"a":2}', title: '{"a":1}', ':expr': 'first()' }])
        const after = body(['widget', { title: '{"a":2}', ':expr': 'second()', ':options': ' { "a": 2, "b": 1 }' }])
        expect(diffExperimentBodies(before, after)).toEqual(expect.arrayContaining([
            { label: 'widget (1) › title', before: '{"a":1}', after: '{"a":2}' },
            { label: 'widget (1) › expr', before: 'first()', after: 'second()' },
        ]))
        expect(diffExperimentBodies(before, after)).toHaveLength(2)
    })
})
