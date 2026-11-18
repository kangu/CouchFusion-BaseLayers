import { describe, expect, it } from 'vitest'
import { assignmentLifetime, experimentCookiePrefix, issueExperimentAssignment, readExperimentAssignments } from './experiment-cookie'

const id = 'd1e7d3de-377a-4891-a4ad-84303514389e'
const other = 'd1e7d3de-377a-4891-a4ad-84303514389f'
const now = Date.UTC(2026, 10, 18)
const secret = 'test-only-key'

describe('experiment assignment cookies', () => {
    it('preserves a run-specific browser unit across visits and rejects edits, expired cookies and cross-run replay', () => {
        const { value, variant } = issueExperimentAssignment(id, secret, now)
        const cookie = experimentCookiePrefix + id + '=' + value
        const [assignment] = readExperimentAssignments('other=x; ' + cookie, secret, now)
        expect(assignment).toMatchObject({ id, variant, unit: expect.stringMatching(/^[a-f0-9]{32}$/) })
        expect(readExperimentAssignments(cookie, secret, now + 86400000)).toEqual([assignment])
        expect(readExperimentAssignments(cookie, secret, now + assignmentLifetime * 1000)).toEqual([])
        expect(readExperimentAssignments(cookie.replace(id, other), secret, now)).toEqual([])
        expect(readExperimentAssignments(cookie.replace('=' + variant, '=' + (variant === 'A' ? 'B' : 'A')), secret, now)).toEqual([])
        expect(readExperimentAssignments(cookie, 'wrong', now)).toEqual([])
    })
})
