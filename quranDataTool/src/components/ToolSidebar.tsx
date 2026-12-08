import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { PageRulePanel } from '@/components/PageRulePanel'
import type { JobState } from '@/components/JobDialog'
import type { PageRule } from '../../shared/format'

type ToolSidebarProps = {
  wordGap: number
  onWordGapChange: (value: number) => void
  wordView: boolean
  onWordViewChange: (value: boolean) => void
  hasSelection: boolean
  busy: boolean
  job: JobState | null
  parallelism: number
  onParallelismChange: (value: number) => void
  onSplit: (scope: 'ayah' | 'page' | 'quran') => void
  onOpenJob: () => void
  rule: {
    page: number | null
    rule: PageRule | null
    onCreate: () => void
    onChange: (rule: PageRule) => void
  }
}

const WORKERS = ['1', '2', '4', '6', '8']

export function ToolSidebar({
  wordGap,
  onWordGapChange,
  wordView,
  onWordViewChange,
  hasSelection,
  busy,
  job,
  parallelism,
  onParallelismChange,
  onSplit,
  onOpenJob,
  rule,
}: ToolSidebarProps) {
  return (
    <aside className="hidden w-72 shrink-0 flex-col overflow-auto border-r bg-background p-3 lg:flex">
      <Section title="Word splitting" defaultOpen>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Space tolerance</span>
            <span className="tabular-nums">{(wordGap * 100).toFixed(2)}%</span>
          </div>
          <Slider
            min={0.001}
            max={0.02}
            step={0.0005}
            value={[wordGap]}
            onValueChange={([v]) => onWordGapChange(v)}
            aria-label="Space tolerance"
          />
          <p className="text-xs text-muted-foreground">
            Larger values split only at wider gaps; smaller values split between closer words.
          </p>

          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Parallel workers</span>
            <Select value={String(parallelism)} onValueChange={(v) => onParallelismChange(Number(v))}>
              <SelectTrigger size="sm" className="w-20" aria-label="Parallel workers">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Workers</SelectLabel>
                  {WORKERS.map((w) => (
                    <SelectItem key={w} value={w}>
                      {w}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="mt-1 flex flex-col gap-1.5">
            <Button size="sm" variant="outline" className="justify-start" disabled={!hasSelection || busy} onClick={() => onSplit('ayah')}>
              Split selected ayah
            </Button>
            <Button size="sm" variant="outline" className="justify-start" disabled={busy} onClick={() => onSplit('page')}>
              Split this page
            </Button>
            <Button size="sm" variant="outline" className="justify-start" disabled={busy} onClick={() => onSplit('quran')}>
              Split whole Quran
            </Button>
          </div>

          {job && (
            <div className="flex items-center justify-between gap-2 rounded-md border p-2 text-xs">
              <span className="tabular-nums text-muted-foreground">
                {job.running ? 'Running' : 'Finished'} · {job.done}/{job.total}
              </span>
              <Button size="sm" variant="ghost" onClick={onOpenJob}>
                View job
              </Button>
            </div>
          )}
        </div>
      </Section>

      <Section title="View" defaultOpen>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="flex flex-col gap-0.5">
            Word boxes
            <span className="text-xs text-muted-foreground">Show sub-boxes grey, with each ayah's outline dashed.</span>
          </span>
          <Switch checked={wordView} onCheckedChange={onWordViewChange} aria-label="Word boxes" />
        </label>
      </Section>

      <Section title="Page rule" defaultOpen>
        {rule.page !== null ? (
          <PageRulePanel page={rule.page} rule={rule.rule} onCreate={rule.onCreate} onChange={rule.onChange} />
        ) : (
          <p className="text-sm text-muted-foreground">Load a page to set its rule.</p>
        )}
      </Section>
    </aside>
  )
}

function Section({
  title,
  defaultOpen = false,
  children,
}: {
  title: string
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Collapsible open={open} onOpenChange={setOpen} defaultOpen={defaultOpen}>
      <CollapsibleTrigger className="group flex w-full items-center justify-between rounded-md px-1 py-2 text-sm font-medium hover:bg-muted/60">
        {title}
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="px-1 pt-1 pb-3">{children}</CollapsibleContent>
    </Collapsible>
  )
}
