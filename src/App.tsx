import { useCallback, useState } from 'react'
import type { StripConfig } from './engine/types'
import { DEFAULT_PLATE_ASPECT, type PlateAspect } from './engine/geometry'
import { DEFAULT_FRAME_LAYOUT } from './engine/layouts'
import { configFromRoll } from './engine/layout'
import { LandingView } from './views/LandingView'
import { BoothView } from './views/BoothView'
import { EditorView } from './views/EditorView'
import { DevelopView } from './views/DevelopView'
import { ResultView } from './views/ResultView'

type Phase = 'landing' | 'booth' | 'editor' | 'developing' | 'result'

export default function App() {
  const [phase, setPhase] = useState<Phase>('landing')
  /** every plate the booth shot this session, in the order they were taken.
   *  The strip only ever points into this array — see engine/layout.ts. */
  const [roll, setRoll] = useState<string[]>([])
  const [config, setConfig] = useState<StripConfig>(() =>
    configFromRoll(DEFAULT_FRAME_LAYOUT, [], DEFAULT_PLATE_ASPECT),
  )

  const startBooth = useCallback(() => {
    setRoll([])
    setPhase('booth')
  }, [])

  /** the booth hands over its whole roll plus the plate shape it shot at; the
   *  layout is chosen afterwards, in the editor */
  const handleCaptured = useCallback((dataUrls: string[], plateAspect: PlateAspect) => {
    setRoll(dataUrls)
    setConfig(configFromRoll(DEFAULT_FRAME_LAYOUT, dataUrls, plateAspect))
    setPhase('editor')
  }, [])

  /** the strip comes out of the camera before anyone is asked to download it */
  const handleEditorDone = useCallback(() => setPhase('developing'), [])
  const handleDeveloped = useCallback(() => setPhase('result'), [])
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
    case 'developing':
      return <DevelopView config={config} onDone={handleDeveloped} />
    case 'result':
      return <ResultView config={config} onRetake={handleRetake} onEdit={handleReopenEditor} />
  }
}
