export interface ContentExperimentGoal {
    id: string
    name: string
    type: 'path' | 'event'
    value: string
}

export interface ContentExperiment {
    id: string
    rev: string
    path: string
    locale: string
    name: string
    variantPath: string
    goalId: string | null
    goal?: ContentExperimentGoal
    siteId?: string
    copyChange?: { from: string; to: string }
    archived?: boolean
    winner?: 'A' | 'B'
    usePublishedPage?: boolean
    active: boolean
}
