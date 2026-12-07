import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Lock,
  LockOpen,
  RotateCcw,
  Shuffle,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Spinner } from '@/components/ui/spinner'
import { PageStage } from '@/components/PageStage'
import { ThemeToggle } from '@/components/ThemeToggle'
import { useJSON } from '@/hooks/useJSON'
import {
  EDITIONS_URL,
  loadJSON,
  pageImageUrl,
  preloadImage,
  type EditionMap,
  type PageBBoxMap,
} from '@/lib/cdn'
import { buildOverlays } from '@/lib/overlays'

const PREFETCH_RADIUS = 2
const SCALE_MIN = 30
const SCALE_MAX = 200
const SCALE_DEFAULT = 100

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

export default function BBoxReviewPage() {
  const editionsState = useJSON<EditionMap>(EDITIONS_URL)
  const editions = editionsState.data

  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [requestedPage, setRequestedPage] = useState<number | null>(null)
  const [scaleX, setScaleX] = useState(SCALE_DEFAULT)
  const [scaleY, setScaleY] = useState(SCALE_DEFAULT)
  const [locked, setLocked] = useState(false)
  const [lockedRatio, setLockedRatio] = useState(1)
  const [shuffleSeed, setShuffleSeed] = useState(0)

  const toggleLock = () => {
    if (!locked) setLockedRatio(scaleY / scaleX)
    setLocked(!locked)
  }

  const setUniformScale = (value: number) => {
    setScaleX(value)
    setScaleY(clamp(Math.round(value * lockedRatio), SCALE_MIN, SCALE_MAX))
  }

  const editionKeys = editions ? Object.keys(editions) : []
  const activeKey =
    selectedKey && editions?.[selectedKey]
      ? selectedKey
      : (editionKeys[0] ?? null)
  const edition = activeKey && editions ? editions[activeKey] : null

  const page = edition
    ? clamp(
          requestedPage ?? edition.first_page,
          edition.first_page,
          edition.last_page
      )
    : null

  const bboxState = useJSON<PageBBoxMap>(edition?.bbox_reversed_norm_url ?? null)
  const pageBoxes = page !== null ? bboxState.data?.[String(page)] : undefined

  const overlays = useMemo(
    () => buildOverlays(pageBoxes),
    // A new page or shuffle seed re-rolls the colours.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageBoxes, page, shuffleSeed]
  )

  useEffect(() => {
    if (!editions) return
    Object.values(editions).forEach((ed) => {
      loadJSON<PageBBoxMap>(ed.bbox_reversed_norm_url).catch(() => undefined)
    })
  }, [editions])

  useEffect(() => {
    if (!edition || page === null) return
    for (let p = page - PREFETCH_RADIUS; p <= page + PREFETCH_RADIUS; p++) {
      if (p >= edition.first_page && p <= edition.last_page) {
        preloadImage(pageImageUrl(edition, p))
      }
    }
  }, [edition, page])

  const goToPage = (next: number) => {
    if (!edition) return
    setRequestedPage(clamp(next, edition.first_page, edition.last_page))
  }

  useEffect(() => {
    if (!edition || page === null) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (step !== 0) {
        setRequestedPage(
          clamp(page + step, edition.first_page, edition.last_page)
        )
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [edition, page])

  if (editionsState.error) {
    return (
      <div className="p-6">
        <Alert variant="destructive">
          <AlertTitle>Could not load editions</AlertTitle>
          <AlertDescription>{editionsState.error}</AlertDescription>
        </Alert>
      </div>
    )
  }

  if (!editions || !edition || page === null) {
    return (
      <div className="flex h-dvh items-center justify-center gap-3 text-sm text-muted-foreground">
        <Spinner />
        Loading editions…
      </div>
    )
  }

  const isFirst = page <= edition.first_page
  const isLast = page >= edition.last_page

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <Button variant="ghost" size="icon" asChild aria-label="All tools">
          <Link to="/" title="All tools">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="text-sm font-semibold tracking-tight">BBox review</h1>
        <Separator orientation="vertical" className="h-5" />

        <EditionSelect
          editions={editions}
          editionKeys={editionKeys}
          activeKey={activeKey}
          onSelect={setSelectedKey}
        />

        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => goToPage(page - 1)}
            disabled={isFirst}
          >
            <ChevronLeft data-icon="inline-start" />
            Previous
          </Button>
          <span className="min-w-28 text-center text-sm tabular-nums">
            Page {page} / {edition.last_page}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => goToPage(page + 1)}
            disabled={isLast}
          >
            Next
            <ChevronRight data-icon="inline-end" />
          </Button>
          <Separator orientation="vertical" className="mx-1 h-5" />
          <ThemeToggle />
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b px-4 py-2.5 text-sm">
        {locked ? (
          <label className="flex items-center gap-3">
            <span className="w-14 text-muted-foreground">Scale</span>
            <Slider
              className="w-44"
              min={SCALE_MIN}
              max={SCALE_MAX}
              step={1}
              value={[scaleX]}
              onValueChange={([v]) => setUniformScale(v)}
            />
            <span className="w-24 text-right tabular-nums">
              {scaleX}% × {scaleY}%
            </span>
          </label>
        ) : (
          <>
            <label className="flex items-center gap-3">
              <span className="w-14 text-muted-foreground">Width</span>
              <Slider
                className="w-44"
                min={SCALE_MIN}
                max={SCALE_MAX}
                step={1}
                value={[scaleX]}
                onValueChange={([v]) => setScaleX(v)}
              />
              <span className="w-12 text-right tabular-nums">{scaleX}%</span>
            </label>
            <label className="flex items-center gap-3">
              <span className="w-14 text-muted-foreground">Height</span>
              <Slider
                className="w-44"
                min={SCALE_MIN}
                max={SCALE_MAX}
                step={1}
                value={[scaleY]}
                onValueChange={([v]) => setScaleY(v)}
              />
              <span className="w-12 text-right tabular-nums">{scaleY}%</span>
            </label>
          </>
        )}
        <Button
          variant={locked ? 'secondary' : 'ghost'}
          size="icon"
          aria-label={locked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
          aria-pressed={locked}
          title={locked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
          onClick={toggleLock}
        >
          {locked ? <Lock /> : <LockOpen />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Reset size"
          title="Reset size"
          onClick={() => {
            setScaleX(SCALE_DEFAULT)
            setScaleY(SCALE_DEFAULT)
            if (locked) setLockedRatio(1)
          }}
        >
          <RotateCcw />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Shuffle colors"
          title="Shuffle colors"
          onClick={() => setShuffleSeed((s) => s + 1)}
        >
          <Shuffle />
        </Button>

        <div className="ml-auto flex items-center gap-2">
          {bboxState.loading && (
            <span className="flex items-center gap-2 text-muted-foreground">
              <Spinner />
              Loading boxes
            </span>
          )}
          {!bboxState.loading && (
            <Badge variant="secondary" className="tabular-nums">
              {overlays.length} boxes
            </Badge>
          )}
        </div>
      </div>

      <main className="min-h-0 flex-1 overflow-auto bg-muted/40 p-6">
        {bboxState.error && (
          <Alert variant="destructive" className="mb-4">
            <AlertTitle>Could not load bboxes</AlertTitle>
            <AlertDescription>{bboxState.error}</AlertDescription>
          </Alert>
        )}
        <PageStage
          src={pageImageUrl(edition, page)}
          alt={`${edition.name} page ${page}`}
          overlays={overlays}
          scaleX={scaleX}
          scaleY={scaleY}
        />
      </main>
    </div>
  )
}

type EditionSelectProps = {
  editions: EditionMap
  editionKeys: string[]
  activeKey: string | null
  onSelect: (key: string) => void
}

function EditionSelect({
  editions,
  editionKeys,
  activeKey,
  onSelect,
}: EditionSelectProps) {
  return (
    <Select value={activeKey ?? undefined} onValueChange={onSelect}>
      <SelectTrigger size="sm" aria-label="Edition">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Edition</SelectLabel>
          {editionKeys.map((key) => {
            const ed = editions[key]
            return (
              <SelectItem key={key} value={key}>
                {ed.name}
                <span className="text-muted-foreground">{ed.riwaya}</span>
                <span className="ml-auto pl-4 text-muted-foreground tabular-nums">
                  p.{ed.first_page}–{ed.last_page}
                </span>
              </SelectItem>
            )
          })}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
