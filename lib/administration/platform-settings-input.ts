import {z} from 'zod'

// An omitted or cleared percentage is not an explicit decision to use 0%.
export const featureRolloutPercentage=z.string().trim().min(1).transform(Number).pipe(z.number().int().min(0).max(100))
