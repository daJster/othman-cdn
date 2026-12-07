import { useEffect, useState } from 'react'
import { loadJSON } from '@/lib/cdn'

type JSONState<T> = {
  data: T | null
  error: string | null
  loading: boolean
}

/** Loads JSON for `url`; a null url means nothing to load yet. */
export function useJSON<T>(url: string | null): JSONState<T> {
  const [state, setState] = useState<{
    url: string
    data: T | null
    error: string | null
  } | null>(null)

  useEffect(() => {
    if (!url) return
    let active = true
    loadJSON<T>(url).then(
      (data) => active && setState({ url, data, error: null }),
      (err: unknown) =>
        active &&
        setState({
          url,
          data: null,
          error: err instanceof Error ? err.message : String(err),
        })
    )
    return () => {
      active = false
    }
  }, [url])

  const current = state !== null && state.url === url
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: url !== null && !current,
  }
}
