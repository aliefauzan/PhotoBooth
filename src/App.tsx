import { useCallback, useState } from 'react'
import type { StripConfig } from './engine/types'
import { DEFAULT_PLATE_ASPECT, type PlateAspect } from './engine/geometry'
import { DEFAULT_LAYOUT } from './engine/catalog'
import { configFromRoll } from './engine/layout'
import { LandingView } from './views/LandingView'
import { BoothView } from './views/BoothView'
import { EditorView } from './views/EditorView'
import { ResultView } from './views/ResultView'

type Phase = 'landing' | 'booth' | 'editor' | 'result'

export default function App() {
  const [phase, setPhase] = useState<Phase>('landing')
  /** every plate the booth shot this session, in the order they were taken.
   *  The strip only ever points into this array — see engine/layout.ts. */
  const [roll, setRoll] = useState<string[]>([])
  const [config, setConfig] = useState<StripConfig>(() =>
    configFromRoll(DEFAULT_LAYOUT, [], DEFAULT_PLATE_ASPECT),
  )

  const startBooth = useCallback(() => {
    setRoll([])
    setPhase('booth')
  }, [])

  /** the booth hands over its whole roll plus the plate shape it shot at; the
   *  layout is chosen afterwards, in the editor */
  const handleCaptured = useCallback((dataUrls: string[], plateAspect: PlateAspect) => {
    setRoll(dataUrls)
    setConfig(configFromRoll(DEFAULT_LAYOUT, dataUrls, plateAspect))
    setPhase('editor')
  }, [])

  const handleEditorDone = useCallback(() => setPhase('result'), [])
  const handleRetake = useCallback(() => setPhase('booth'), [])
  const handleReopenEditor = useCallback(() => setPhase('editor'), [])

  switch (phase) {
    case 'landing':
      return <LandingView onStart={startBooth} />
    case 'booth':
      return <BoothView onCaptured={handleCaptured} onCancel={() => setPhase('landing')} />
    case 'editor':
      return (
        <EditorView config={config} roll={roll} onChange={setConfig} onDone={handleEditorDone} />
      )
    case 'result':
      return <ResultView config={config} onRetake={handleRetake} onEdit={handleReopenEditor} />
  }
}
