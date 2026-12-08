import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import type { PageRule, Rect } from '../../shared/format'

type PageRulePanelProps = {
  page: number
  rule: PageRule | null
  /** Creates the rule when none exists, or resets it to the page defaults. */
  onCreate: () => void
  onChange: (rule: PageRule) => void
}

const FRAME_KEYS = ['top', 'left', 'bottom', 'right'] as const
type FrameFields = Record<(typeof FRAME_KEYS)[number], string>

export function PageRulePanel({ page, rule, onCreate, onChange }: PageRulePanelProps) {
  if (!rule) {
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p className="font-semibold">Page {page} rule</p>
        <p className="text-muted-foreground">
          No frame or fixed height is set for this page. Boxes are unconstrained until you set one.
        </p>
        <Button size="sm" variant="outline" className="self-start" onClick={onCreate}>
          Set rule for page {page}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">Page {page} rule</p>
        <Button size="sm" variant="ghost" onClick={onCreate}>
          Reset rule
        </Button>
      </div>

      <FrameEditor key={`frame:${page}:${JSON.stringify(rule.frame)}`} rule={rule} onChange={onChange} />

      <HeightEditor key={`height:${page}`} rule={rule} onChange={onChange} />
    </div>
  )
}

function FrameEditor({ rule, onChange }: { rule: PageRule; onChange: (rule: PageRule) => void }) {
  const [fields, setFields] = useState<FrameFields>({
    top: String(rule.frame.top),
    left: String(rule.frame.left),
    bottom: String(rule.frame.bottom),
    right: String(rule.frame.right),
  })

  const parsed = FRAME_KEYS.map((k) => Number(fields[k]))
  const valid =
    parsed.every((v, i) => fields[FRAME_KEYS[i]].trim() !== '' && Number.isFinite(v) && v >= 0 && v <= 1) &&
    parsed[0] < parsed[2] &&
    parsed[1] < parsed[3]

  const commit = () => {
    if (!valid) return
    const frame: Rect = { top: parsed[0], left: parsed[1], bottom: parsed[2], right: parsed[3] }
    if (JSON.stringify(frame) !== JSON.stringify(rule.frame)) onChange({ ...rule, frame })
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground">Frame (boxes cannot leave it)</p>
      <div className="grid grid-cols-2 gap-2">
        {FRAME_KEYS.map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <Label htmlFor={`frame-${key}`} className="text-xs capitalize text-muted-foreground">
              {key}
            </Label>
            <Input
              id={`frame-${key}`}
              type="number"
              step={0.001}
              min={0}
              max={1}
              className="h-8 tabular-nums"
              value={fields[key]}
              aria-invalid={!valid}
              onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          </div>
        ))}
      </div>
      {!valid && <p className="text-xs text-destructive">Values must be 0–1, top above bottom and left before right.</p>}
    </div>
  )
}

function HeightEditor({ rule, onChange }: { rule: PageRule; onChange: (rule: PageRule) => void }) {
  const [height, setHeight] = useState(rule.height)
  const [bounds, setBounds] = useState({ min: String(rule.minHeight), max: String(rule.maxHeight) })

  useEffect(() => {
    setHeight(rule.height)
  }, [rule.height])

  const min = Number(bounds.min)
  const max = Number(bounds.max)
  const boundsValid = Number.isFinite(min) && Number.isFinite(max) && min > 0 && min < max && max <= 1

  const commitBounds = () => {
    if (!boundsValid) return
    const nextHeight = Math.min(max, Math.max(min, height))
    onChange({ ...rule, minHeight: min, maxHeight: max, height: nextHeight })
    setHeight(nextHeight)
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground">Fixed box height for all boxes on this page</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="height-min" className="text-xs text-muted-foreground">
            Min
          </Label>
          <Input
            id="height-min"
            type="number"
            step={0.001}
            className="h-8 tabular-nums"
            value={bounds.min}
            aria-invalid={!boundsValid}
            onChange={(e) => setBounds({ ...bounds, min: e.target.value })}
            onBlur={commitBounds}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="height-max" className="text-xs text-muted-foreground">
            Max
          </Label>
          <Input
            id="height-max"
            type="number"
            step={0.001}
            className="h-8 tabular-nums"
            value={bounds.max}
            aria-invalid={!boundsValid}
            onChange={(e) => setBounds({ ...bounds, max: e.target.value })}
            onBlur={commitBounds}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </div>
      </div>
      {!boundsValid && <p className="text-xs text-destructive">Min must be above 0, below max, and max at most 1.</p>}

      <div className="flex items-center gap-3">
        <Slider
          className="flex-1"
          min={Number.isFinite(min) && min > 0 ? min : rule.minHeight}
          max={Number.isFinite(max) && max > min ? max : rule.maxHeight}
          step={0.001}
          value={[height]}
          onValueChange={([v]) => setHeight(v)}
          onValueCommit={([v]) => {
            if (v !== rule.height) onChange({ ...rule, height: v })
          }}
        />
        <span className="w-16 text-right tabular-nums">{height.toFixed(3)}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        Releasing the slider resizes every box on this page to this height, keeping each box centred.
      </p>
    </div>
  )
}
