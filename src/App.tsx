import { useCallback, useState } from 'react'
import type { StripConfig, Shot } from './engine/types'
import { DEFAULT_PLATE_ASPECT, type PlateAspect } from './engine/geometry'
import { LandingView } from './views/LandingView'
import { BoothView } from './views/BoothView'
import { EditorView } from './views/EditorView'
import { ResultView } from './views/ResultView'

type Phase = 'landing' | 'booth' | 'editor' | 'result'

function makeShots(count: number): Shot[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `shot-${i}-${Math.random().toString(36).slice(2, 8)}`,
    dataUrl: null,
    frameStyle: 'stamp',
    stickers: [],
  }))
}

export default function App() {
  const [phase, setPhase] = useState<Phase>('landing')
  const [config, setConfig] = useState<StripConfig>(() => ({
    shots: makeShots(3),
    caption: '',
    plateAspect: DEFAULT_PLATE_ASPECT,
  }))

  const startBooth = useCallback(() => {
    setConfig({ shots: makeShots(3), caption: '', plateAspect: DEFAULT_PLATE_ASPECT })
    setPhase('booth')
  }, [])

  /** the booth reports the plate shape it shot at along with the plates */
  const handleCaptured = useCallback((dataUrls: string[], plateAspect: PlateAspect) => {
    setConfig((prev) => {
      const shots = prev.shots.map((shot, i) => ({
        ...shot,
        dataUrl: dataUrls[i] ?? shot.dataUrl,
      }))
      return { ...prev, shots, plateAspect }
    })
    setPhase('editor')
  }, [])

  const handleEditorDone = useCallback(() => setPhase('result'), [])
  const handleRetake = useCallback(() => setPhase('landing'), [])

  switch (phase) {
    case 'landing':
      return <LandingView onStart={startBooth} />
    case 'booth':
      return (
        <BoothView
          shotCount={config.shots.length}
          frameStyles={config.shots.map((s) => s.frameStyle)}
          onCaptured={handleCaptured}
          onCancel={() => setPhase('landing')}
        />
      )
    case 'editor':
      return <EditorView config={config} onChange={setConfig} onDone={handleEditorDone} />
    case 'result':
      return <ResultView config={config} onRetake={handleRetake} />
  }
}
