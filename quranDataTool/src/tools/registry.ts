import type { ComponentType } from 'react'
import { BoxSelect, type LucideIcon } from 'lucide-react'
import BBoxReviewPage from '@/pages/BBoxReviewPage'

export type ToolDefinition = {
  id: string
  name: string
  description: string
  path: string
  icon: LucideIcon
  component: ComponentType
}

/** Every tool listed on the landing page and routed by the app. */
export const tools: ToolDefinition[] = [
  {
    id: 'bbox-review',
    name: 'BBox review',
    description:
      'Browse the CDN Quran pages and check the normalized bboxes of each edition, with independent width and height scaling.',
    path: '/tools/bbox-review',
    icon: BoxSelect,
    component: BBoxReviewPage,
  },
]
