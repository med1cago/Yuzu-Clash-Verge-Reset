import { emit } from '@tauri-apps/api/event'

// Track observed mutations, even when the final snapshot equals the first.
let revision = 0
export function invalidateSelection() {
  revision++
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window)
    void emit('ririko-selection-change').catch(() => {})
}
export function selectionRevision() {
  return revision
}
