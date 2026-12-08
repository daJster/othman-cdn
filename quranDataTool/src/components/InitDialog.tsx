import { useEffect, useMemo, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Spinner } from '@/components/ui/spinner'
import { api, type InitJob, type LocalStatus } from '@/lib/api'
import type { EditionMap } from '../../shared/format'

type InitDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => void
}

const STAGE_LABEL: Record<string, string> = {
  idle: 'Waiting',
  metadata: 'Fetching editions',
  bboxes: 'Fetching bboxes',
  pages: 'Copying page images',
  done: 'Done',
  error: 'Failed',
}

export function InitDialog({ open, onOpenChange, onDone }: InitDialogProps) {
  const [editions, setEditions] = useState<EditionMap | null>(null)
  const [status, setStatus] = useState<LocalStatus | null>(null)
  const [withPages, setWithPages] = useState(true)
  const [job, setJob] = useState<InitJob | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    setJob(null)
    Promise.all([api.editions('remote'), api.localStatus()]).then(
      ([ed, st]) => {
        setEditions(ed)
        setStatus(st)
        if (st.job.running) setJob(st.job)
      },
      (err: unknown) => setError(err instanceof Error ? err.message : String(err))
    )
  }, [open])

  useEffect(() => {
    if (!open || !job?.running) return
    const timer = setInterval(() => {
      api.localStatus().then((st) => {
        setStatus(st)
        setJob(st.job)
        if (!st.job.running && st.job.stage === 'done') onDone()
      }, () => undefined)
    }, 700)
    return () => clearInterval(timer)
  }, [open, job?.running, onDone])

  const total = useMemo(
    () =>
      editions
        ? Object.values(editions).reduce((n, e) => n + e.last_page - e.first_page + 1, 0)
        : 0,
    [editions]
  )

  const start = async () => {
    setError(null)
    try {
      setJob(await api.initLocal({ pages: withPages }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const finished = job?.stage === 'done' && !job.running
  const progress = job && job.total > 0 ? Math.round((job.done / job.total) * 100) : 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{status?.initialized ? 'Local copy' : 'Create local copy'}</DialogTitle>
          <DialogDescription>
            Copies the CDN data into {status?.root ?? 'the local folder'} so you can edit it. The CDN is
            never changed; publish the export yourself.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertTitle>Could not start</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!editions && !error && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Reading the CDN editions…
          </p>
        )}

        {editions && (
          <div className="flex flex-col gap-3 text-sm">
            <div className="rounded-md border p-3">
              <p className="font-medium">What will be copied</p>
              <ul className="mt-1 list-inside list-disc text-muted-foreground">
                <li>editions.json and quran.json</li>
                {Object.values(editions).map((e) => (
                  <li key={e.name}>
                    {e.name} bboxes
                    {withPages ? ` and pages ${e.first_page}–${e.last_page}` : ''}
                  </li>
                ))}
              </ul>
            </div>

            {status?.initialized && (
              <div className="flex flex-col gap-1 text-muted-foreground">
                {Object.entries(status.pages).map(([name, p]) => (
                  <span key={name} className="tabular-nums">
                    {name}: {p.have} / {p.total} page images present
                  </span>
                ))}
              </div>
            )}

            <Label className="flex items-center gap-2 font-normal">
              <Checkbox
                checked={withPages}
                onCheckedChange={(v) => setWithPages(v === true)}
                disabled={job?.running}
              />
              Also copy all page images ({total} images; slower, works offline)
            </Label>

            {job && (
              <div className="flex flex-col gap-2">
                <div className="flex justify-between text-muted-foreground">
                  <span>{STAGE_LABEL[job.stage]}</span>
                  <span className="tabular-nums">
                    {job.total > 0 ? `${job.done} / ${job.total}` : job.message}
                  </span>
                </div>
                <Progress value={progress} />
                {job.error && <p className="text-destructive">{job.error}</p>}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {finished ? 'Close' : 'Cancel'}
          </Button>
          {!finished && (
            <Button onClick={start} disabled={!editions || !!job?.running}>
              {job?.running ? (
                <>
                  <Spinner data-icon="inline-start" />
                  Copying…
                </>
              ) : (
                'Start copy'
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
