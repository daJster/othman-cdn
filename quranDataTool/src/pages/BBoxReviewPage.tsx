import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  LockOpen,
  Check,
  MousePointer2,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Shuffle,
  SquarePlus,
  Trash2,
  TriangleAlert,
  Undo2,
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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { PageStage, type StageMode } from '@/components/PageStage'
import { InspectorPanel } from '@/components/InspectorPanel'
import { ToolSidebar } from '@/components/ToolSidebar'
import { JobDialog, type JobState } from '@/components/JobDialog'
import { ThemeToggle } from '@/components/ThemeToggle'
import { api, type SourceInfo } from '@/lib/api'
import { InitDialog } from '@/components/InitDialog'
import {
  addBox,
  parseLocation,
  removeAyah,
  removeBox,
  applyPageRule,
  constrainBox,
  defaultPageRule,
  fixAllOverlaps,
  setPageBoxes,
  unionBoxes,
  setAyahPage,
  setBox,
  type Selection,
} from '@/lib/bboxEdit'
import { buildPageOverlays } from '@/lib/overlays'
import {
  DEFAULT_SEGMENT,
  loadImage,
  segmentPage,
  wordIdsInBox,
  wordsInBox,
  type SegmentedPage,
} from '@/lib/segment'
import { runPool, Semaphore } from '@/lib/pool'
import { useBBoxSession } from '@/hooks/useBBoxSession'
import {
  ayahsOnPage,
  pageBoxes,
  validateCanonical,
  type EditionMap,
  type Issue,
  type NormBBox,
  type PageRule,
  type Rect,
  type SourceId,
} from '../../shared/format'

const PREFETCH_RADIUS = 2
const SCALE_MIN = 30
const SCALE_MAX = 200
const SCALE_DEFAULT = 100

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

const expandRect = (r: NormBBox, m: number): Rect => ({
  top: Math.max(0, r.top - m),
  left: Math.max(0, r.left - m),
  bottom: Math.min(1, r.bottom + m),
  right: Math.min(1, r.right + m),
})

const SOURCE_LABEL: Record<SourceId, string> = {
  remote: 'Remote CDN',
  local: 'Local',
}

export default function BBoxReviewPage() {
  const [source, setSource] = useState<SourceId>('remote')
  const [initOpen, setInitOpen] = useState(false)
  const [action, setAction] = useState('')
  const [wordGap, setWordGap] = useState(DEFAULT_SEGMENT.wordGap)
  const [wordView, setWordView] = useState(false)
  const [parallelism, setParallelism] = useState(4)
  const [job, setJob] = useState<JobState | null>(null)
  const [jobOpen, setJobOpen] = useState(false)
  const cancelRef = useRef(false)
  const [sourceRefresh, setSourceRefresh] = useState(0)

  const [sources, setSources] = useState<SourceInfo[]>([])
  const [editions, setEditions] = useState<EditionMap | null>(null)
  const [editionsError, setEditionsError] = useState<string | null>(null)
  const [editionKey, setEditionKey] = useState<string | null>(null)
  const [requestedPage, setRequestedPage] = useState<number | null>(null)
  const [scaleX, setScaleX] = useState(SCALE_DEFAULT)
  const [scaleY, setScaleY] = useState(SCALE_DEFAULT)
  const [locked, setLocked] = useState(false)
  const [lockedRatio, setLockedRatio] = useState(1)
  const [shuffleSeed, setShuffleSeed] = useState(0)
  const [mode, setMode] = useState<StageMode>('select')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.sources().then(setSources, () => setSources([]))
  }, [sourceRefresh])

  useEffect(() => {
    let active = true
    setEditions(null)
    setEditionsError(null)
    api.editions(source).then(
      (data) => active && setEditions(data),
      (err: unknown) =>
        active && setEditionsError(err instanceof Error ? err.message : String(err))
    )
    return () => {
      active = false
    }
  }, [source, sourceRefresh])

  const editionKeys = editions ? Object.keys(editions) : []
  const activeKey =
    editionKey && editions?.[editionKey] ? editionKey : (editionKeys[0] ?? null)
  const meta = activeKey && editions ? editions[activeKey] : null

  const session = useBBoxSession(source, meta?.name ?? null)
  const canonical = session.canonical

  const page = meta
    ? clamp(requestedPage ?? meta.first_page, meta.first_page, meta.last_page)
    : null

  const issues: Issue[] = useMemo(
    () => (canonical && meta ? validateCanonical(canonical, meta, session.rules) : []),
    [canonical, meta, session.rules]
  )
  const rule = page !== null ? (session.rules[String(page)] ?? null) : null

  const updateRule = (next: PageRule | null) => {
    if (page === null) return
    if (next) session.edit((c) => applyPageRule(c, page, next))
    session.setRule(page, next)
  }

  const changeFrame = (frame: Rect) => {
    if (!rule) return
    updateRule({ ...rule, frame })
  }

  const createRule = () => {
    if (page === null || !canonical) return
    const belongs = pageBoxes(canonical, page).length > 0
    if (!belongs) return
    updateRule(defaultPageRule(canonical, page))
    toast.info(`Reset the page ${page} rule to the boxes' current extents.`)
  }

  const overlapCount = issues.filter((i) => i.code === 'overlap').length

  const fixIt = () => {
    if (!canonical) return
    const result = fixAllOverlaps(canonical, session.rules)
    if (result.fixed === 0) {
      toast.info('No overlapping boxes could be fixed automatically.')
      return
    }
    session.edit(() => result.canonical)
    const message =
      `Fixed ${result.fixed} overlapping pair${result.fixed === 1 ? '' : 's'} across the edition.` +
      (result.remaining.length > 0
        ? ` ${result.remaining.length} could not be split automatically; adjust them by hand.`
        : '')
    if (result.remaining.length > 0) toast.error(message)
    else toast.success(message)
  }
  const errorCount = issues.filter((i) => i.level === 'error').length
  const visibleIssues = issues.filter((i) => i.level !== 'info')

  const overlays = useMemo(
    () =>
      canonical && page !== null ? buildPageOverlays(canonical, page, shuffleSeed, issues) : [],
    [canonical, page, shuffleSeed, issues]
  )

  useEffect(() => {
    if (!meta || page === null) return
    for (let p = page - PREFETCH_RADIUS; p <= page + PREFETCH_RADIUS; p++) {
      if (p >= meta.first_page && p <= meta.last_page) {
        new Image().src = api.pageUrl(source, meta.name, p)
      }
    }
  }, [meta, page, source])

  const confirmDiscardEdits = () =>
    !session.dirty || window.confirm('You have unsaved changes. Discard them?')

  const changeSource = (next: SourceId) => {
    if (next === source || !confirmDiscardEdits()) return
    setSource(next)
    setRequestedPage(null)
    setSelection(null)
  }

  const changeEdition = (key: string) => {
    if (key === activeKey || !confirmDiscardEdits()) return
    setEditionKey(key)
    setRequestedPage(null)
    setSelection(null)
  }

  const goToPage = (next: number) => {
    if (!meta) return
    setRequestedPage(clamp(next, meta.first_page, meta.last_page))
  }

  const moveBox = (sel: Selection, box: NormBBox) =>
    session.edit((c) => setBox(c, sel, box))

  const drawBox = (box: NormBBox) => {
    if (!canonical) return
    if (!selection) {
      toast.info('Select an ayah first, then draw its box.')
      return
    }
    const count = canonical.surahs[selection.surah]?.ayat[selection.ayah]?.bboxes.length ?? 0
    session.edit((c) => addBox(c, selection.surah, selection.ayah, box))
    setSelection({ ...selection, index: count })
  }

  const removeFromInspector = (sel: Selection) => {
    session.edit((c) => removeBox(c, sel))
    if (selection && selection.surah === sel.surah && selection.ayah === sel.ayah) {
      if (selection.index === sel.index) setSelection(null)
      else if (selection.index > sel.index) setSelection({ ...selection, index: selection.index - 1 })
    }
  }

  const moveAyahPage = (surah: string, ayah: string, target: number) => {
    session.edit((c) => setAyahPage(c, surah, ayah, target))
    toast.success(`Moved ${surah}:${ayah} to page ${target}.`)
  }

  const deleteSelected = () => {
    if (!selection) return
    session.edit((c) => removeBox(c, selection))
    setSelection(null)
  }

  const locateIssue = (issue: Issue) => {
    const loc = issue.location && parseLocation(issue.location)
    if (!loc || !canonical) return
    const entry = canonical.surahs[loc.surah]?.ayat[loc.ayah]
    if (!entry) return
    setRequestedPage(entry.page_num)
    setSelection(entry.bboxes.length > 0 ? { ...loc, index: 0 } : null)
  }

  const removeEntry = (issue: Issue) => {
    const loc = issue.location && parseLocation(issue.location)
    if (!loc) return
    session.edit((c) => removeAyah(c, loc.surah, loc.ayah))
    setSelection(null)
    toast.success(`Removed ayah entry ${issue.location}.`)
  }

  const copyRef = useRef<{ surah: string; ayah: string; box: NormBBox } | null>(null)

  const copySelectedBox = () => {
    if (!selection || !canonical) return
    const box = canonical.surahs[selection.surah]?.ayat[selection.ayah]?.bboxes[selection.index]
    if (!box) return
    copyRef.current = { surah: selection.surah, ayah: selection.ayah, box }
    toast.info(`Copied the box of ${selection.surah}:${selection.ayah}.`)
  }

  const pasteBox = () => {
    const clip = copyRef.current
    if (!clip) {
      toast.info('Nothing copied yet. Select a box and press Ctrl+C.')
      return
    }
    const entry = canonical?.surahs[clip.surah]?.ayat[clip.ayah]
    if (!entry) {
      toast.error(`${clip.surah}:${clip.ayah} is not in this edition.`)
      return
    }
    const index = entry.bboxes.length
    session.edit((c) => addBox(c, clip.surah, clip.ayah, clip.box))
    if (entry.page_num !== page) setRequestedPage(entry.page_num)
    setSelection({ surah: clip.surah, ayah: clip.ayah, index })
    toast.success(`Pasted a box onto ${clip.surah}:${clip.ayah} (page ${entry.page_num}).`)
  }

  const splitWords = async (scope: 'ayah' | 'page' | 'quran') => {
    if (!canonical || !meta || page === null) return
    if (scope === 'ayah' && !selection) {
      toast.info('Select a box first, then split its ayah.')
      return
    }

    type Task = { surah: string; ayah: string; page: number; absolute: number }
    const tasks: Task[] = []
    const areas = new Map<string, NormBBox>()
    const pageFrames = new Map<number, NormBBox>()

    const pages =
      scope === 'quran'
        ? Array.from({ length: meta.last_page - meta.first_page + 1 }, (_, i) => meta.first_page + i)
        : [page]

    for (const p of pages) {
      let ayat = ayahsOnPage(canonical, p)
      if (scope === 'ayah' && selection) {
        ayat = ayat.filter((a) => a.surah === selection.surah && a.ayah === selection.ayah)
      }
      const frame = unionBoxes(ayat.flatMap((a) => a.entry.bboxes))
      if (!frame) continue
      pageFrames.set(p, frame)
      for (const a of ayat) {
        const area = unionBoxes(a.entry.bboxes)
        if (!area) continue
        areas.set(`${a.surah}:${a.ayah}`, area)
        tasks.push({ surah: a.surah, ayah: a.ayah, page: p, absolute: a.entry.absolute_number })
      }
    }

    if (tasks.length === 0) {
      toast.info('No ayat with boxes to split.')
      return
    }

    cancelRef.current = false
    setBusy(true)
    let done = 0
    setJob({
      scope,
      done: 0,
      total: tasks.length,
      running: true,
      stopping: false,
      startedAt: Date.now(),
      finishedAt: null,
    })
    setJobOpen(true)

    const segments = new Map<number, Promise<SegmentedPage>>()
    const resolvedSegments = new Map<number, SegmentedPage>()
    const segmentSemaphore = new Semaphore(Math.min(3, parallelism))

    const pageSegment = (p: number) => {
      let pending = segments.get(p)
      if (!pending) {
        const frame = pageFrames.get(p) ?? { top: 0, left: 0, bottom: 1, right: 1 }
        pending = segmentSemaphore.run(async () => {
          const img = await loadImage(api.pageUrl(source, meta.name, p))
          const seg = segmentPage(img, expandRect(frame, 0.02), { ...DEFAULT_SEGMENT, wordGap })
          resolvedSegments.set(p, seg)
          return seg
        })
        segments.set(p, pending)
      }
      return pending
    }

    try {
      const claims = new Map<string, { page: number; absolute: number; ids: number[] }>()
      await runPool(
        tasks,
        parallelism,
        async (task) => {
          const seg = await pageSegment(task.page)
          const area = areas.get(`${task.surah}:${task.ayah}`)
          if (!area) return
          const ids = wordIdsInBox(seg.words, area)
          if (ids.length > 0) {
            claims.set(`${task.surah}:${task.ayah}`, { page: task.page, absolute: task.absolute, ids })
          }
        },
        () => cancelRef.current,
        (count, total) => {
          done = count
          setJob((job) => (job ? { ...job, done: count, total } : job))
        }
      )
      // One word can fall inside several overlapping ayah boxes; the lowest
      // absolute number keeps it so concurrent tasks never duplicate a word.
      const owner = new Map<string, string>()
      for (const [key, claim] of claims) {
        for (const id of claim.ids) {
          const wordKey = `${claim.page}:${id}`
          const previous = owner.get(wordKey)
          const previousAbsolute = previous ? (claims.get(previous)?.absolute ?? Infinity) : Infinity
          if (claim.absolute <= previousAbsolute) owner.set(wordKey, key)
        }
      }

      const targetKeys: string[] = []
      const boxes: NormBBox[][] = []
      for (const [key, claim] of claims) {
        const seg = resolvedSegments.get(claim.page)
        if (!seg) continue
        const pageRule = session.rules[String(claim.page)] ?? null
        const unique = claim.ids
          .filter((id) => owner.get(`${claim.page}:${id}`) === key)
          .map((id) => seg.words[id]?.box)
          .filter((b): b is NormBBox => Boolean(b))
          .map((b) => (pageRule ? constrainBox(b, pageRule) : b))
        if (unique.length === 0) continue
        targetKeys.push(key)
        boxes.push(unique)
      }

      if (targetKeys.length === 0) {
        toast.info('No words were found to split.')
        setJob((job) => (job ? { ...job, running: false, finishedAt: Date.now() } : job))
        return
      }

      const targets = targetKeys.map((key) => {
        const [surah, ayah] = key.split(':')
        return { surah, ayah }
      })
      session.edit((current) => {
        const applied = setPageBoxes(current, targets, boxes, null)
        return fixAllOverlaps(applied, session.rules).canonical
      })

      const boxCount = boxes.reduce((n, b) => n + b.length, 0)
      const stopped = cancelRef.current
      setJob((job) =>
        job ? { ...job, done, running: false, stopping: false, finishedAt: Date.now() } : job
      )
      toast.success(
        `${stopped ? 'Stopped' : 'Split'} words into ${boxCount} boxes across ${targetKeys.length} ayat.`
      )
    } catch (err) {
      setJob((job) => (job ? { ...job, running: false, finishedAt: Date.now() } : job))
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const runSegmentation = async () => {
    if (!canonical || !meta || page === null) return
    setBusy(true)
    try {
      let active = rule
      if (!active) {
        active = defaultPageRule(canonical, page)
        session.setRule(page, active)
      }

      const img = await loadImage(api.pageUrl(source, meta.name, page))
      const seg = segmentPage(img, active.frame, { ...DEFAULT_SEGMENT, wordGap })
      const ayat = ayahsOnPage(canonical, page).sort(
        (a, b) => a.entry.absolute_number - b.entry.absolute_number
      )
      if (ayat.length === 0) {
        toast.error('No ayat are assigned to this page.')
        return
      }
      const wordCount = seg.words.length
      // Header medallions can add leading groups; drop them to line up with the page's ayat.
      const groups =
        seg.groups.length > ayat.length
          ? seg.groups.slice(seg.groups.length - ayat.length)
          : seg.groups
      const ornamentCount = seg.ornaments.length

      if (groups.length === ayat.length) {
        const applied = setPageBoxes(canonical, ayat, groups, active)
        session.edit(() => fixAllOverlaps(applied, session.rules).canonical)
        toast.success(
          `Found ${ornamentCount} ayah ornaments: split the page into ${ayat.length} ayat and ${wordCount} word boxes.`
        )
      } else {
        const claimed = new Set<string>()
        const boxes = ayat.map(({ entry }) => {
          const area = unionBoxes(entry.bboxes)
          if (!area) return []
          return wordsInBox(seg.words, area).filter((w) => {
            const key = `${w.top.toFixed(4)}:${w.left.toFixed(4)}`
            if (claimed.has(key)) return false
            claimed.add(key)
            return true
          })
        })
        const usable = boxes.map((b, i) => (b.length > 0 ? b : ayat[i].entry.bboxes))
        const applied = setPageBoxes(canonical, ayat, usable, active)
        session.edit(() => fixAllOverlaps(applied, session.rules).canonical)
        toast.info(
          `Found ${ornamentCount} ornaments for ${ayat.length} ayat, so ayah boundaries were kept; split ${wordCount} words inside the existing ayah boxes and resolved overlaps.`
        )
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const runAction = (value: string) => {
    if (value === 'segment') void runSegmentation()
    else if (value === 'split-ayah') void splitWords('ayah')
    else if (value === 'split-page') void splitWords('page')
    else if (value === 'split-quran') void splitWords('quran')
    else if (value === 'fix') fixIt()
    else if (value === 'reset-rule') createRule()
  }

  const zoomBy = useCallback((factor: number) => {
    setScaleX((value) => clamp(Math.round(value * factor), SCALE_MIN, SCALE_MAX))
    setScaleY((value) => clamp(Math.round(value * factor), SCALE_MIN, SCALE_MAX))
  }, [])

  const localReady = source === 'local'
  const ready = session.status === 'ready' && canonical && meta && page !== null
  const canSave = ready && localReady && session.dirty && errorCount === 0 && !busy
  const canExport = ready && localReady && !session.dirty && errorCount === 0 && !busy

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (['INPUT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable)) return
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()

      if (mod && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) session.redo()
        else session.undo()
        return
      }
      if (mod && key === 'y') {
        e.preventDefault()
        session.redo()
        return
      }
      if (mod && e.shiftKey && key === 's') {
        e.preventDefault()
        if (canExport) void onExport()
        return
      }
      if (mod && key === 's') {
        e.preventDefault()
        if (canSave) void onSave()
        return
      }
      if (mod && key === 'c' && selection) {
        e.preventDefault()
        copySelectedBox()
        return
      }
      if (mod && key === 'v') {
        e.preventDefault()
        pasteBox()
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault()
        deleteSelected()
        return
      }
      if (e.key === 'Escape') {
        setSelection(null)
        return
      }
      if (meta && page !== null && e.key === 'ArrowRight') goToPage(page + 1)
      if (meta && page !== null && e.key === 'ArrowLeft') goToPage(page - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const onSave = async () => {
    setBusy(true)
    try {
      await session.save()
      toast.success(`Saved ${meta?.name} to the local copy.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const onExport = async () => {
    if (!meta) return
    setBusy(true)
    try {
      const result = await api.exportEdition(meta.name)
      toast.success(`Exported ${meta.name} to exports/${result.dir}. Publish it manually when you're ready.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  if (editionsError) {
    return (
      <div className="p-6">
        <Alert variant="destructive">
          <AlertTitle>Could not load editions</AlertTitle>
          <AlertDescription>{editionsError}</AlertDescription>
        </Alert>
      </div>
    )
  }

  const sourceOptions = (['remote', 'local'] as const).map((id) => {
    const info = sources.find((s) => s.id === id)
    return { value: id, label: SOURCE_LABEL[id], available: info?.available ?? id === 'remote' }
  })

  const isFirst = !!meta && page !== null && page <= meta.first_page
  const isLast = !!meta && page !== null && page >= meta.last_page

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

        <div className="flex items-center gap-1">
          <Select value={source} onValueChange={(v) => changeSource(v as SourceId)}>
            <SelectTrigger size="sm" aria-label="Source">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>Source</SelectLabel>
                {sourceOptions.map((s) => (
                  <SelectItem key={s.value} value={s.value} disabled={!s.available}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Create local copy"
            title={localReady ? 'Manage the local copy' : 'Create the local copy from the CDN'}
            onClick={() => setInitOpen(true)}
          >
            <Plus />
          </Button>
        </div>

        <Select value={activeKey ?? undefined} onValueChange={changeEdition} disabled={!editions}>
          <SelectTrigger size="sm" aria-label="Edition">
            <SelectValue placeholder="Loading editions…" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Edition</SelectLabel>
              {editionKeys.map((key) => (
                <SelectItem key={key} value={key}>
                  {editions![key].name}
                  <span className="text-muted-foreground">{editions![key].riwaya}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>

        <Select
          value={action}
          onValueChange={(value) => {
            setAction('')
            runAction(value)
          }}
        >
          <SelectTrigger size="sm" aria-label="Actions" className="w-28">
            <SelectValue placeholder="Actions" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Split words</SelectLabel>
              <SelectItem value="split-ayah">Selected ayah</SelectItem>
              <SelectItem value="split-page">This page</SelectItem>
              <SelectItem value="split-quran">Whole Quran</SelectItem>
            </SelectGroup>
            <SelectGroup>
              <SelectLabel>Page</SelectLabel>
              <SelectItem value="segment">Segment page (ornaments)</SelectItem>
              <SelectItem value="fix">Fix overlaps</SelectItem>
              <SelectItem value="reset-rule">Reset rule</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>

        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => page !== null && goToPage(page - 1)} disabled={!ready || isFirst}>
            <ChevronLeft data-icon="inline-start" />
            Previous
          </Button>
          <span className="min-w-28 text-center text-sm tabular-nums">
            {page !== null && meta ? `Page ${page} / ${meta.last_page}` : '—'}
          </span>
          <Button variant="outline" size="sm" onClick={() => page !== null && goToPage(page + 1)} disabled={!ready || isLast}>
            Next
            <ChevronRight data-icon="inline-end" />
          </Button>
          <Separator orientation="vertical" className="mx-1 h-5" />
          <ThemeToggle />
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2.5 text-sm">
        {locked ? (
          <label className="flex items-center gap-3">
            <span className="w-14 text-muted-foreground">Scale</span>
            <Slider
              className="w-40"
              min={SCALE_MIN}
              max={SCALE_MAX}
              step={1}
              value={[scaleX]}
              onValueChange={([v]) => {
                setScaleX(v)
                setScaleY(clamp(Math.round(v * lockedRatio), SCALE_MIN, SCALE_MAX))
              }}
            />
            <span className="w-24 text-right tabular-nums">
              {scaleX}% × {scaleY}%
            </span>
          </label>
        ) : (
          <>
            <label className="flex items-center gap-3">
              <span className="w-14 text-muted-foreground">Width</span>
              <Slider className="w-36" min={SCALE_MIN} max={SCALE_MAX} step={1} value={[scaleX]} onValueChange={([v]) => setScaleX(v)} />
              <span className="w-12 text-right tabular-nums">{scaleX}%</span>
            </label>
            <label className="flex items-center gap-3">
              <span className="w-14 text-muted-foreground">Height</span>
              <Slider className="w-36" min={SCALE_MIN} max={SCALE_MAX} step={1} value={[scaleY]} onValueChange={([v]) => setScaleY(v)} />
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
          onClick={() => {
            if (!locked) setLockedRatio(scaleY / scaleX)
            setLocked(!locked)
          }}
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
        <Button variant="ghost" size="icon" aria-label="Shuffle colors" title="Shuffle colors" onClick={() => setShuffleSeed((s) => s + 1)}>
          <Shuffle />
        </Button>
        <span className="hidden text-xs text-muted-foreground xl:inline">Scroll over the page to zoom · Alt+scroll to pan</span>

        <Separator orientation="vertical" className="h-5" />

        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={mode}
          onValueChange={(v) => v && setMode(v as StageMode)}
          aria-label="Edit mode"
        >
          <ToggleGroupItem value="select">
            <MousePointer2 data-icon="inline-start" />
            Select
          </ToggleGroupItem>
          <ToggleGroupItem value="draw">
            <SquarePlus data-icon="inline-start" />
            Draw box
          </ToggleGroupItem>
        </ToggleGroup>

        <Button variant="ghost" size="icon" aria-label="Undo" title="Undo (Ctrl+Z)" onClick={session.undo} disabled={!session.canUndo}>
          <Undo2 />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" onClick={session.redo} disabled={!session.canRedo}>
          <Redo2 />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Delete box" title="Delete selected box (Delete)" onClick={deleteSelected} disabled={!selection}>
          <Trash2 />
        </Button>

        <div className="ml-auto flex items-center gap-2">
          {!localReady ? (
            <Badge variant="secondary">Remote (read-only)</Badge>
          ) : session.dirty ? (
            <Badge className="gap-1 border-transparent bg-amber-500/15 text-amber-700 dark:text-amber-400">
              <TriangleAlert data-icon="inline-start" />
              Not saved
            </Badge>
          ) : (
            <Badge className="gap-1 border-transparent bg-emerald-600/15 text-emerald-700 dark:text-emerald-400">
              <Check data-icon="inline-start" />
              Saved
            </Badge>
          )}
          <Button variant="outline" size="sm" onClick={onSave} disabled={!canSave}>
            <Save data-icon="inline-start" />
            Save local
          </Button>
          <Button variant="outline" size="sm" onClick={onExport} disabled={!canExport}>
            <Download data-icon="inline-start" />
            Export
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
      <ToolSidebar
        wordGap={wordGap}
        onWordGapChange={setWordGap}
        wordView={wordView}
        onWordViewChange={setWordView}
        hasSelection={selection !== null}
        busy={busy}
        job={job}
        parallelism={parallelism}
        onParallelismChange={setParallelism}
        onSplit={(scope) => void splitWords(scope)}
        onOpenJob={() => setJobOpen(true)}
        rule={{ page, rule, onCreate: createRule, onChange: updateRule }}
      />
      <main className="min-h-0 flex-1 overflow-auto bg-muted/40 p-6">
        <div className="mb-4 flex flex-col gap-3">
          {session.status === 'error' && (
            <Alert variant="destructive">
              <AlertTitle>Could not load this edition</AlertTitle>
              <AlertDescription>{session.error}</AlertDescription>
            </Alert>
          )}

          {session.status === 'loading' && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Loading {meta?.name ?? 'edition'} from {SOURCE_LABEL[source]}…
            </div>
          )}

          {ready && !localReady && (
            <Alert>
              <AlertTitle>Remote CDN is read-only</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center gap-2">
                <span>Create the local copy with the + button to edit and save.</span>
                <Button size="sm" variant="outline" onClick={() => setInitOpen(true)}>
                  Create local copy
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {ready && visibleIssues.length > 0 && (
            <Alert variant={errorCount > 0 ? 'destructive' : 'default'}>
              <AlertTitle className="flex flex-wrap items-center gap-2">
                {errorCount > 0
                  ? `${errorCount} error(s) block saving and exporting`
                  : 'Warnings'}
                {overlapCount > 0 && (
                  <Button size="sm" variant="outline" onClick={fixIt}>
                    Fix it
                  </Button>
                )}
              </AlertTitle>
              <AlertDescription>
                <ul className="flex max-h-56 flex-col gap-1 overflow-auto pt-1">
                  {visibleIssues.slice(0, 40).map((issue, i) => (
                    <li key={`${issue.code}-${i}`} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{issue.level}</span>
                      <span>{issue.message}</span>
                      {issue.location && (
                        <Button size="sm" variant="outline" onClick={() => locateIssue(issue)}>
                          Go to {issue.location}
                        </Button>
                      )}
                      {issue.code === 'duplicate_absolute' && issue.location && (
                        <Button size="sm" variant="ghost" onClick={() => removeEntry(issue)}>
                          Remove entry
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
        </div>

        {ready && (
          <PageStage
            src={api.pageUrl(source, meta.name, page)}
            alt={`${meta.name} page ${page}`}
            overlays={overlays}
            selected={selection}
            mode={mode}
            rule={rule}
            wordView={wordView}
            scaleX={scaleX}
            scaleY={scaleY}
            onSelect={setSelection}
            onMoveBox={moveBox}
            onDrawBox={drawBox}
            onFrameChange={changeFrame}
            onZoom={zoomBy}
          />
        )}
      </main>
      {ready && canonical && meta && page !== null && (
        <aside className="w-80 shrink-0 overflow-auto border-l bg-background p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-semibold">Page {page}</span>
            <Badge variant="secondary" className="tabular-nums">
              {overlays.length} boxes
            </Badge>
          </div>
          <Separator className="mb-3" />
          <InspectorPanel
            canonical={canonical}
            selection={selection}
            firstPage={meta.first_page}
            lastPage={meta.last_page}
            currentPage={page}
            onSelect={setSelection}
            onSetBox={(sel, box) => session.edit((c) => setBox(c, sel, box))}
            onRemoveBox={removeFromInspector}
            onSetPage={moveAyahPage}
            onGoToPage={goToPage}
          />
        </aside>
      )}
      </div>

      <JobDialog
        job={job}
        open={jobOpen}
        onOpenChange={setJobOpen}
        onStop={() => {
          cancelRef.current = true
          setJob((current) => (current ? { ...current, stopping: true } : current))
        }}
      />

      <InitDialog
        open={initOpen}
        onOpenChange={setInitOpen}
        onDone={() => {
          setSourceRefresh((n) => n + 1)
          setSource('local')
          setRequestedPage(null)
          setSelection(null)
          session.reload()
        }}
      />
    </div>
  )
}
