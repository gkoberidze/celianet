import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Cable,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Download,
  Globe2,
  Layers3,
  Maximize2,
  Minimize2,
  Network,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Tornado,
  Zap,
} from 'lucide-react'
import './App.css'
import { cityPresets, type CityId } from './data/cityPresets'
import { NetworkCanvas, type InteractionTool, type NetworkMode } from './components/NetworkCanvas'
import {
  computeKruskalMST,
  computeNetworkResilience,
  createNetwork,
  destroyAt,
  runMonteCarloStressTest,
  severEdge,
  tickPhysarum,
  totalCableCost,
  type NetworkState,
  type StressTestResult,
} from './physics/physarumEngine'

function App() {
  const [cityId, setCityId] = useState<CityId>('tbilisi')
  const [network, setNetwork] = useState<NetworkState>(() => createNetwork(
    cityPresets.tbilisi.nodes,
    cityPresets.tbilisi.map,
  ))
  const [baselineMst, setBaselineMst] = useState(() => computeKruskalMST(network.nodes, network.edges))
  const [mode, setMode] = useState<NetworkMode>('bio')
  const [tool, setTool] = useState<InteractionTool>('inspect')
  const [collapsedLeft, setCollapsedLeft] = useState(false)
  const [collapsedRight, setCollapsedRight] = useState(false)
  const [presentationMode, setPresentationMode] = useState(false)
  const [selectedDisasterId, setSelectedDisasterId] = useState(cityPresets.tbilisi.disasters[0]?.id ?? '')
  const [recovery, setRecovery] = useState<{
    scenario: (typeof cityPresets.tbilisi.disasters)[number]
    startedAt: number
    elapsed: number
    stabilized: boolean
  } | null>(null)
  const [mathCollapsed, setMathCollapsed] = useState(false)
  const [benchmark, setBenchmark] = useState<StressTestResult | null>(null)
  const [benchmarkRunning, setBenchmarkRunning] = useState(false)
  const [disasterRevision, setDisasterRevision] = useState(0)
  const networkRef = useRef(network)
  const modeRef = useRef(mode)
  const recoveryFluxRef = useRef({ previous: 0, stableSamples: 0 })
  const benchmarkTimeoutRef = useRef<number | null>(null)
  const recoveryStartedAt = recovery?.startedAt ?? null
  const recoveryStabilized = recovery?.stabilized ?? false

  useEffect(() => {
    networkRef.current = network
  }, [network])

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  useEffect(() => {
    if (mode !== 'bio') return
    const timer = window.setInterval(() => {
      setNetwork((current) => tickPhysarum(current, {
        mu: 1.25,
        gamma: 0.72,
        dt: 0.14,
        pairCount: 2,
        iterations: 12,
      }))
    }, 100)
    return () => window.clearInterval(timer)
  }, [mode])

  useEffect(() => {
    if (recoveryStartedAt === null || recoveryStabilized) return
    const timer = window.setInterval(() => {
      const current = networkRef.current
      const flux = current.edges.reduce((sum, edge) => (
        edge.severed || edge.pruned ? sum : sum + Math.abs(edge.flux)
      ), 0)
      const currentResilience = computeNetworkResilience(current.nodes, current.edges)
      const activeNodeCount = current.nodes.filter((node) => node.alive).length
      const previous = recoveryFluxRef.current.previous
      const relativeChange = Math.abs(flux - previous) / Math.max(flux, previous, 0.0001)
      recoveryFluxRef.current = {
        previous: flux,
        stableSamples: relativeChange < 0.035 && flux > 0.0001
          ? recoveryFluxRef.current.stableSamples + 1
          : 0,
      }

      setRecovery((currentRecovery) => {
        if (!currentRecovery || currentRecovery.stabilized) return currentRecovery
        const elapsed = (Date.now() - recoveryStartedAt) / 1000
        const stabilized = modeRef.current === 'bio'
          && elapsed >= 1.2
          && activeNodeCount >= 2
          && flux > 0.000001
          && currentResilience >= 99
          && (recoveryFluxRef.current.stableSamples >= 3 || elapsed >= 3)
        return { ...currentRecovery, elapsed, stabilized }
      })
    }, 100)
    return () => window.clearInterval(timer)
  }, [recoveryStartedAt, recoveryStabilized])

  useEffect(() => () => {
    if (benchmarkTimeoutRef.current !== null) window.clearTimeout(benchmarkTimeoutRef.current)
  }, [])

  const cancelBenchmark = () => {
    if (benchmarkTimeoutRef.current === null) return
    window.clearTimeout(benchmarkTimeoutRef.current)
    benchmarkTimeoutRef.current = null
    setBenchmarkRunning(false)
  }

  const city = cityPresets[cityId]
  const selectedDisaster = city.disasters.find((scenario) => scenario.id === selectedDisasterId) ?? city.disasters[0] ?? null
  const activeNodes = useMemo(() => network.nodes.filter((node) => node.alive), [network.nodes])
  const activeNodeIds = useMemo(() => new Set(activeNodes.map((node) => node.id)), [activeNodes])
  const currentEdgesByKey = useMemo(
    () => new Map(network.edges.map((edge) => [`${edge.a}:${edge.b}`, edge])),
    [network.edges],
  )
  const mstEdges = useMemo(
    () => baselineMst.map((edge) => {
      const current = currentEdgesByKey.get(`${edge.a}:${edge.b}`)
      const endpointsAlive = activeNodeIds.has(edge.a) && activeNodeIds.has(edge.b)
      return { ...edge, severed: !current || current.severed || !endpointsAlive }
    }),
    [baselineMst, currentEdgesByKey, activeNodeIds],
  )
  const visibleEdges = mode === 'bio' ? network.edges : mstEdges
  const activeEdges = visibleEdges.filter((edge) => (
    !edge.severed
      && !edge.pruned
      && activeNodeIds.has(edge.a)
      && activeNodeIds.has(edge.b)
  ))
  const resilience = computeNetworkResilience(network.nodes, activeEdges)
  const cableCost = totalCableCost(activeEdges, mode)
  const totalFlux = useMemo(
    () => network.edges.reduce((sum, edge) => (
      edge.severed || edge.pruned ? sum : sum + Math.abs(edge.flux)
    ), 0),
    [network.edges],
  )

  const switchCity = (newCityId: CityId) => {
    cancelBenchmark()
    const nextCity = cityPresets[newCityId]
    const nextNetwork = createNetwork(nextCity.nodes, nextCity.map)
    setCityId(newCityId)
    setNetwork(nextNetwork)
    setBaselineMst(computeKruskalMST(nextNetwork.nodes, nextNetwork.edges))
    setBenchmark(null)
    setRecovery(null)
    setSelectedDisasterId(nextCity.disasters[0]?.id ?? '')
    setMode('bio')
    setTool('inspect')
  }

  const resetNetwork = () => {
    cancelBenchmark()
    const nextNetwork = createNetwork(city.nodes, city.map)
    setNetwork(nextNetwork)
    setBaselineMst(computeKruskalMST(nextNetwork.nodes, nextNetwork.edges))
    setBenchmark(null)
    setRecovery(null)
  }

  const triggerScenario = () => {
    if (!selectedDisaster) return
    cancelBenchmark()
    recoveryFluxRef.current = { previous: 0, stableSamples: 0 }
    setDisasterRevision((revision) => revision + 1)
    setNetwork((current) => destroyAt(
      current,
      selectedDisaster.center[0],
      selectedDisaster.center[1],
      selectedDisaster.radius,
    ))
    setRecovery({
      scenario: selectedDisaster,
      startedAt: Date.now(),
      elapsed: 0,
      stabilized: false,
    })
    setMode('bio')
    setTool('inspect')
  }

  const triggerLocalDisaster = (latitude: number, longitude: number, radius: number) => {
    cancelBenchmark()
    const scenario: (typeof cityPresets.tbilisi.disasters)[number] = {
      id: 'local-impact',
      cityId,
      title: 'Local network impact',
      subtitle: 'Rerouting around the damaged area',
      center: [latitude, longitude],
      radius,
    }
    recoveryFluxRef.current = { previous: 0, stableSamples: 0 }
    setDisasterRevision((revision) => revision + 1)
    setNetwork((current) => destroyAt(current, latitude, longitude, radius))
    setRecovery({ scenario, startedAt: Date.now(), elapsed: 0, stabilized: false })
    setMode('bio')
    setTool('inspect')
  }

  const runBenchmark = () => {
    if (benchmarkRunning) return
    const networkSnapshot = network
    const mstSnapshot = mstEdges
    setBenchmarkRunning(true)
    benchmarkTimeoutRef.current = window.setTimeout(() => {
      setBenchmark(runMonteCarloStressTest(
        networkSnapshot.edges,
        mstSnapshot,
        networkSnapshot.nodes,
        100,
      ))
      setBenchmarkRunning(false)
      benchmarkTimeoutRef.current = null
    }, 20)
  }

  const exportGeoJson = () => {
    const features = [
      ...network.nodes.map((node) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [Number(node.lng.toFixed(6)), Number(node.lat.toFixed(6))],
        },
        properties: {
          id: node.id,
          name: node.name,
          type: node.hub ? 'primary-hub' : 'substation',
          alive: node.alive,
          pressure: Number(node.pressure.toFixed(5)),
        },
      })),
      ...visibleEdges.map((edge) => {
        const from = network.nodes.find((node) => node.id === edge.a)
        const to = network.nodes.find((node) => node.id === edge.b)
        return {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [from, to].filter((node) => node !== undefined).map((node) => [
              Number(node.lng.toFixed(6)),
              Number(node.lat.toFixed(6)),
            ]),
          },
          properties: {
            from: edge.a,
            to: edge.b,
            lengthKm: Number(edge.length.toFixed(3)),
            conductivity: Number(edge.D.toFixed(5)),
            flux: Number(edge.flux.toFixed(7)),
            severed: edge.severed,
            pruned: Boolean(edge.pruned),
          },
        }
      }),
    ]
    const geoJson = {
      type: 'FeatureCollection',
      name: `${city.name} CeliaNet infrastructure`,
      metadata: {
        city: city.name,
        country: city.country,
        mode: mode === 'bio' ? 'CeliaNet Bio-Solver' : 'Traditional MST',
        exportedAt: new Date().toISOString(),
      },
      features,
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(geoJson, null, 2)], { type: 'application/geo+json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `celianet-${cityId}-network.geojson`
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const activateTool = (nextTool: Exclude<InteractionTool, 'inspect'>) => {
    setTool((current) => current === nextTool ? 'inspect' : nextTool)
  }

  return (
    <main className={`app-shell${presentationMode ? ' presentation-mode' : ''}`}>
      <NetworkCanvas
        network={network}
        visibleEdges={visibleEdges}
        cityId={cityId}
        cityCenter={city.coordinates}
        cityZoom={city.zoom}
        mode={mode}
        tool={tool}
        hazard={recovery?.scenario ?? null}
        disasterRevision={disasterRevision}
        onDisaster={triggerLocalDisaster}
        onCut={(edge) => {
          cancelBenchmark()
          setNetwork((current) => severEdge(current, edge))
        }}
      />
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark"><Activity size={20} strokeWidth={2.2} /></div>
          <div>
            <p className="brand-name">CeliaNet</p>
            <p className="brand-subtitle">Bio-inspired infrastructure engine</p>
          </div>
        </div>

        <div className="top-controls">
          <label className="sr-only" htmlFor="city-select">Select city</label>
          <select
            id="city-select"
            className="control-select"
            value={cityId}
            onChange={(event) => switchCity(event.target.value as CityId)}
          >
            <option value="tbilisi">Tbilisi · GE</option>
            <option value="tokyo">Tokyo · JP</option>
          </select>

          <label className="sr-only" htmlFor="disaster-select">Disaster scenario</label>
          <select
            id="disaster-select"
            className="control-select scenario-select"
            value={selectedDisaster?.id ?? ''}
            onChange={(event) => setSelectedDisasterId(event.target.value)}
          >
            {city.disasters.map((scenario) => (
              <option key={scenario.id} value={scenario.id}>{scenario.title}</option>
            ))}
          </select>
          <button
            className="scenario-button"
            onClick={triggerScenario}
            disabled={!selectedDisaster}
            aria-label="Run selected disaster scenario"
            title={selectedDisaster?.subtitle ?? 'Select a disaster scenario'}
          >
            <Tornado size={14} /><span>Run scenario</span>
          </button>

          <div className="mode-switch" role="group" aria-label="Network design mode">
            <button
              className={`mode-button ${mode === 'bio' ? 'active bio' : ''}`}
              onClick={() => setMode('bio')}
              aria-pressed={mode === 'bio'}
              title="CeliaNet Bio-Solver"
            >
              <Sparkles size={14} /><span>Bio-Solver</span>
            </button>
            <button
              className={`mode-button ${mode === 'mst' ? 'active mst' : ''}`}
              onClick={() => setMode('mst')}
              aria-pressed={mode === 'mst'}
              title="Traditional Engineering — Minimum Spanning Tree"
            >
              <Layers3 size={14} /><span>Traditional MST</span>
            </button>
          </div>

          <div className="tool-toggle" role="group" aria-label="Simulation interaction tools">
            <button
              className={`icon-button ${tool === 'disaster' ? 'selected disaster' : ''}`}
              onClick={() => activateTool('disaster')}
              aria-label={tool === 'disaster' ? 'Exit earthquake mode' : 'Trigger earthquake'}
              aria-pressed={tool === 'disaster'}
              title="Earthquake / Disaster mode"
            >
              <Tornado size={16} />
            </button>
            <button
              className={`icon-button ${tool === 'cut' ? 'selected cut' : ''}`}
              onClick={() => activateTool('cut')}
              aria-label={tool === 'cut' ? 'Exit cable cut mode' : 'Sever a cable'}
              aria-pressed={tool === 'cut'}
              title="Cut line mode"
            >
              <Cable size={16} />
            </button>
          </div>
          <button
            className="pitch-button"
            onClick={() => setPresentationMode((current) => !current)}
            aria-label={presentationMode ? 'Exit pitch view' : 'Enter pitch view'}
            aria-pressed={presentationMode}
            title={presentationMode ? 'Exit pitch view' : 'Expand network for presentation'}
          >
            {presentationMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span>{presentationMode ? 'Exit pitch view' : 'Pitch view'}</span>
          </button>
        </div>

        <div className="status-pill"><span className="status-dot" />Live simulation</div>
      </header>

      <aside className="hud-panel left">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">The idea</p>
            <h2 className="panel-title">Resilience, simply</h2>
          </div>
          <button
            className="collapse-button"
            onClick={() => setCollapsedLeft((current) => !current)}
            aria-label={collapsedLeft ? 'Expand project explanation' : 'Collapse project explanation'}
          >
            {collapsedLeft ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        </div>
        {!collapsedLeft && (
          <div className="panel-body">
            <div className="pitch-explainer">
              <div className="pitch-explainer-block">
                <span className="pitch-explainer-label">THE PROBLEM</span>
                <p>The MST uses the shortest set of links, so one cut can split the network.</p>
              </div>
              <div className="pitch-explainer-block response">
                <span className="pitch-explainer-label">CELIANET’S RESPONSE</span>
                <p>Flow shifts around damage and strengthens alternate routes to keep stations connected.</p>
              </div>
              <div className="pitch-demo-hint">
                <Tornado size={14} />
                <span>Trigger a disaster or cut a cable above, then compare Bio-Solver with Traditional MST.</span>
              </div>
            </div>
            <div className="section-rule" />
            <button className="action-button" onClick={resetNetwork}>
              <RotateCcw size={14} /> Reset network
            </button>
            <button className="action-button primary" onClick={runBenchmark} disabled={benchmarkRunning}>
              {benchmarkRunning ? <Activity size={14} className="animate-pulse" /> : <Play size={14} />}
              {benchmarkRunning ? 'Testing 100 scenarios…' : 'Run 100-disaster benchmark'}
            </button>
            <button className="action-button" onClick={exportGeoJson}>
              <Download size={14} /> Export GeoJSON
            </button>
            <div className="benchmark-note">
              <Shield size={13} />
              <span>Each trial randomly removes 15% of active links. Reachability is scored across all live node pairs.</span>
            </div>
          </div>
        )}
      </aside>

      <aside className="hud-panel right">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Network telemetry</p>
            <h2 className="panel-title">{city.name} / grid health</h2>
          </div>
          <button
            className="collapse-button"
            onClick={() => setCollapsedRight((current) => !current)}
            aria-label={collapsedRight ? 'Expand network telemetry' : 'Collapse network telemetry'}
          >
            {collapsedRight ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
          </button>
        </div>
        {!collapsedRight && (
          <div className="panel-body">
            <div className="metric-grid">
              <div className="metric-card">
                <div className="metric-label"><Network size={13} />Active arteries</div>
                <div className="metric-value">{activeEdges.length}<small>/ {visibleEdges.length}</small></div>
              </div>
              <div className="metric-card">
                <div className="metric-label"><Zap size={13} />Cable cost</div>
                <div className="metric-value">${(cableCost / 1_000_000).toFixed(2)}<small>M</small></div>
              </div>
              <div className="metric-card wide">
                <div className="resilience-head">
                  <div className="metric-label"><Shield size={13} />Grid resilience</div>
                  <div className="metric-value">{resilience.toFixed(1)}<small>%</small></div>
                </div>
                <div className="resilience-track"><div className="resilience-fill" style={{ width: `${Math.min(100, resilience)}%` }} /></div>
              </div>
            </div>

            <div className="benchmark-card">
              <div className="benchmark-header">
                <span className="benchmark-title">Disaster stress test</span>
                <span className="benchmark-badge">{benchmark ? `${benchmark.iterations} RUNS` : 'NOT RUN'}</span>
              </div>
              {benchmark ? (
                <>
                  <div className="benchmark-row">
                    <span className="benchmark-name bio">CeliaNet bio</span>
                    <span className="benchmark-stat">{benchmark.bioSurvival.toFixed(1)}<small>%</small></span>
                    <span className="benchmark-stat">${(benchmark.bioCost / 1_000_000).toFixed(2)}<small>M</small></span>
                  </div>
                  <div className="benchmark-row">
                    <span className="benchmark-name traditional">Traditional MST</span>
                    <span className="benchmark-stat">{benchmark.mstSurvival.toFixed(1)}<small>%</small></span>
                    <span className="benchmark-stat">${(benchmark.mstCost / 1_000_000).toFixed(2)}<small>M</small></span>
                  </div>
                  <div className="benchmark-note"><Check size={12} /><span>15% of active edges severed per scenario · paired network comparison</span></div>
                </>
              ) : (
                <div className="benchmark-empty">
                  Run the 100-disaster benchmark to compare pair reachability after randomized cable failures.
                </div>
              )}
            </div>

            <div className="section-rule" />
            <div className="benchmark-note">
              <Globe2 size={13} />
              <span>{city.region} · {activeNodes.length} live substations</span>
            </div>
          </div>
        )}
      </aside>

      {recovery && (
        <div className={`recovery-banner${recovery.stabilized ? ' stabilized' : ''}`} role="status">
          <span className="recovery-pulse" />
          <span className="recovery-copy">
            <strong>{recovery.stabilized ? 'GRID STABILIZED' : 'REROUTING FLUX...'}</strong>
            <small>{recovery.scenario.title} · {recovery.elapsed.toFixed(1)}s</small>
          </span>
        </div>
      )}

      <section className={`math-inspector${mathCollapsed ? ' collapsed' : ''}`} aria-label="PDE Math Inspector">
        <div className="math-inspector-header">
          <span className="math-status" />
          <span>PDE MATH INSPECTOR</span>
          <button onClick={() => setMathCollapsed((current) => !current)} aria-label={mathCollapsed ? 'Expand PDE Math Inspector' : 'Collapse PDE Math Inspector'}>
            {mathCollapsed ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
          </button>
        </div>
        {!mathCollapsed && (
          <div className="math-inspector-body">
            <code>dDᵢⱼ/dt = |Qᵢⱼ|<sup>μ</sup> / (1 + |Qᵢⱼ|<sup>μ</sup>) − γDᵢⱼ</code>
            <span>Σ |Q|             <strong>{totalFlux.toFixed(5)}</strong></span>
          </div>
        )}
      </section>

      <div className="canvas-legend" aria-hidden="true">
        <span className="legend-item"><span className="legend-dot source" />SOURCE</span>
        <span className="legend-item"><span className="legend-dot node" />SUBSTATION</span>
        <span className="legend-item"><span className="legend-line" />FLUX INTENSITY</span>
        <span className="legend-item"><CircleHelp size={11} />{tool === 'inspect' ? 'SELECT A TOOL' : tool === 'disaster' ? 'CLICK TO SIMULATE IMPACT' : 'CLICK A CABLE TO SEVER'}</span>
      </div>
    </main>
  )
}

export default App
