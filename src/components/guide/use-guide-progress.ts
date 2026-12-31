import { useState } from 'react'

import script from './script.json'

// Carry unfinished progress forward as each tutorial installment ships.
export const progressKey = 'verge.ririko.guide.progress'

function resume() {
  try {
    const saved = localStorage.getItem(progressKey)
    if (!saved) {
      const second = localStorage.getItem('verge.ririko.guide.part2')
      if (second === 'complete')
        return script.findIndex((row) => row.id === 'connections.search')
      const previous =
        second ?? localStorage.getItem('verge.ririko.guide.part1')
      const start = previous === 'complete' ? 'proxies.direct' : previous
      return Math.max(
        0,
        script.findIndex((line) => line.id === start),
      )
    }
    if (saved === 'complete') return -1
    return Math.max(
      0,
      script.findIndex((line) => line.id === saved),
    )
  } catch {
    return 0
  }
}

export function useGuideProgress() {
  const [index, setIndex] = useState(resume)
  return {
    index,
    setIndex,
    previewDark: script[index]?.id.startsWith('ending.') ?? false,
  }
}
