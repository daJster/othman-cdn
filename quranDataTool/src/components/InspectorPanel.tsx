import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import type { Canonical, NormBBox } from '../../shared/format'
import type { Selection } from '@/lib/bboxEdit'

type InspectorPanelProps = {
  canonical: Canonical
  selection: Selection | null
  firstPage: number
  lastPage: number
  currentPage: number
  onSelect: (sel: Selection) => void
  onSetBox: (sel: Selection, box: NormBBox) => void
  onRemoveBox: (sel: Selection) => void
  onSetPage: (surah: string, ayah: string, page: number) => void
  onGoToPage: (page: number) => void
}

type Fields = { top: string; left: string; bottom: string; right: string }

const FIELD_KEYS = ['top', 'left', 'bottom', 'right'] as const

function toFields(box: NormBBox): Fields {
  return {
    top: String(box.top),
    left: String(box.left),
    bottom: String(box.bottom),
    right: String(box.right),
  }
}

function parseBox(fields: Fields): NormBBox | string {
  const values = FIELD_KEYS.map((k) => Number(fields[k]))
  if (values.some((v, i) => fields[FIELD_KEYS[i]].trim() === '' || !Number.isFinite(v))) {
    return 'All four values are required.'
  }
  const [top, left, bottom, right] = values
  if (values.some((v) => v < 0 || v > 1)) return 'Values must be between 0 and 1.'
  if (top >= bottom) return 'Top must be smaller than bottom.'
  if (left >= right) return 'Left must be smaller than right.'
  return { top, left, bottom, right }
}

export function InspectorPanel({
  canonical,
  selection,
  firstPage,
  lastPage,
  currentPage,
  onSelect,
  onSetBox,
  onRemoveBox,
  onSetPage,
  onGoToPage,
}: InspectorPanelProps) {
  if (!selection) {
    return (
      <div className="flex flex-col gap-2 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Inspector</p>
        <p>Select a box on the page to inspect its ayah. The ayah stays selected when you change pages.</p>
      </div>
    )
  }

  const entry = canonical.surahs[selection.surah]?.ayat[selection.ayah]
  if (!entry) {
    return <p className="text-sm text-destructive">{selection.surah}:{selection.ayah} is not in this edition.</p>
  }

  const onPage = entry.page_num === currentPage

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <p className="font-semibold">
            Surah {selection.surah} · Ayah {selection.ayah}
          </p>
          <Badge variant={onPage ? 'secondary' : 'default'}>{onPage ? 'On this page' : 'Other page'}</Badge>
        </div>
        <p className="text-muted-foreground tabular-nums">
          Absolute #{entry.absolute_number} · {entry.bboxes.length} box{entry.bboxes.length === 1 ? '' : 'es'}
        </p>
        <PageField
          key={`${selection.surah}:${selection.ayah}:${entry.page_num}`}
          page={entry.page_num}
          firstPage={firstPage}
          lastPage={lastPage}
          onSet={(page) => onSetPage(selection.surah, selection.ayah, page)}
          onGo={() => onGoToPage(entry.page_num)}
        />
      </div>

      <Separator />

      <div className="flex flex-col gap-3">
        <p className="font-medium">Boxes</p>
        {entry.bboxes.length === 0 && <p className="text-muted-foreground">This ayah has no boxes.</p>}
        {entry.bboxes.map((box, index) => {
          const sel: Selection = { surah: selection.surah, ayah: selection.ayah, index }
          const isSelected = selection.index === index
          return (
            <BoxRow
              key={`${selection.surah}:${selection.ayah}:${index}:${box.top}:${box.left}:${box.bottom}:${box.right}`}
              index={index}
              box={box}
              selected={isSelected}
              onSelect={() => onSelect(sel)}
              onCommit={(next) => onSetBox(sel, next)}
              onRemove={() => onRemoveBox(sel)}
            />
          )
        })}
      </div>
    </div>
  )
}

function PageField({
  page,
  firstPage,
  lastPage,
  onSet,
  onGo,
}: {
  page: number
  firstPage: number
  lastPage: number
  onSet: (page: number) => void
  onGo: () => void
}) {
  const [draft, setDraft] = useState(String(page))
  const value = Number(draft)
  const valid = Number.isInteger(value) && value >= firstPage && value <= lastPage
  const changed = valid && value !== page

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ayah-page">Page</Label>
          <Input
            id="ayah-page"
            type="number"
            min={firstPage}
            max={lastPage}
            className="h-8 w-24"
            value={draft}
            aria-invalid={!valid}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && changed) onSet(value)
            }}
          />
        </div>
        <Button size="sm" variant="outline" disabled={!changed} onClick={() => onSet(value)}>
          Move ayah
        </Button>
        <Button size="sm" variant="ghost" onClick={onGo}>
          Go to page {page}
        </Button>
      </div>
      {!valid && (
        <p className="text-xs text-destructive">
          Page must be between {firstPage} and {lastPage}.
        </p>
      )}
    </div>
  )
}

function BoxRow({
  index,
  box,
  selected,
  onSelect,
  onCommit,
  onRemove,
}: {
  index: number
  box: NormBBox
  selected: boolean
  onSelect: () => void
  onCommit: (box: NormBBox) => void
  onRemove: () => void
}) {
  const [fields, setFields] = useState<Fields>(() => toFields(box))
  const parsed = parseBox(fields)
  const error = typeof parsed === 'string' ? parsed : null

  return (
    <div
      className={`flex flex-col gap-2 rounded-md border p-3 ${selected ? 'border-foreground' : 'border-border'}`}
      onFocus={onSelect}
    >
      <div className="flex items-center justify-between">
        <button type="button" className="font-medium" onClick={onSelect}>
          Box {index + 1}
        </button>
        <Button size="icon-sm" variant="ghost" aria-label={`Delete box ${index + 1}`} onClick={onRemove}>
          <Trash2 />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {FIELD_KEYS.map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <Label htmlFor={`box-${index}-${key}`} className="text-xs capitalize text-muted-foreground">
              {key}
            </Label>
            <Input
              id={`box-${index}-${key}`}
              type="number"
              step={0.001}
              min={0}
              max={1}
              className="h-8 tabular-nums"
              value={fields[key]}
              aria-invalid={!!error}
              onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
              onBlur={() => {
                if (typeof parsed !== 'string' && (parsed.top !== box.top || parsed.left !== box.left || parsed.bottom !== box.bottom || parsed.right !== box.right)) {
                  onCommit(parsed)
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          </div>
        ))}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
