import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { Layers3, LockKeyhole, Minus, Move, Plus } from 'lucide-react'
import type { GeoCoordinate, CityId, DisasterPreset } from '../data/cityPresets'
import type { CityEdge, CityNode, NetworkState } from '../physics/physarumEngine'

export type InteractionTool = 'inspect' | 'disaster' | 'cut'
export type NetworkMode = 'bio' | 'mst'
type Basemap = 'dark' | 'satellite'

interface NetworkCanvasProps {
  network: NetworkState
  visibleEdges: CityEdge[]
  cityId: CityId
  cityCenter: GeoCoordinate
  cityZoom: number
  mode: NetworkMode
  tool: InteractionTool
  hazard: DisasterPreset | null
  disasterRevision: number
  onDisaster: (latitude: number, longitude: number, radius: number) => void
  onCut: (edge: CityEdge) => void
}

interface Particle {
  edgeIndex: number
  position: number
  speed: number
  size: number
}

interface Shockwave {
  x: number
  y: number
  age: number
}

interface Point {
  x: number
  y: number
}

interface EdgeGeometry {
  edge: CityEdge
  from: Point
  to: Point
  control: Point
  reinforced: boolean
}

const PARTICLE_COUNT = Math.min(600, (navigator.hardwareConcurrency || 4) <= 4 ? 240 : 320)
const DARK_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
const DARK_LABEL_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'
const SATELLITE_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'

function makeEdgeGeometry(
  edge: CityEdge,
  a: CityNode,
  b: CityNode,
  points: Map<string, Point>,
  mode: NetworkMode,
  reinforced: boolean,
): EdgeGeometry | null {
  const from = points.get(a.id)
  const to = points.get(b.id)
  if (!from || !to) return null
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.max(1, Math.hypot(dx, dy))
  const bend = mode === 'bio' ? Math.min(7, length * 0.045) : 0
  return {
    edge,
    from,
    to,
    control: {
      x: (from.x + to.x) / 2 - (dy / length) * bend,
      y: (from.y + to.y) / 2 + (dx / length) * bend,
    },
    reinforced,
  }
}

function drawEdge(context: CanvasRenderingContext2D, geometry: EdgeGeometry, mode: NetworkMode) {
  const { edge, from, to, control } = geometry
  context.beginPath()
  context.moveTo(from.x, from.y)
  context.quadraticCurveTo(control.x, control.y, to.x, to.y)
  if (mode === 'mst') {
    context.strokeStyle = 'rgba(151, 174, 116, 0.78)'
    context.lineWidth = 1.5
    context.globalCompositeOperation = 'source-over'
    context.stroke()
    return
  }

  const intensity = Math.min(1, Math.abs(edge.flux) * 11 + edge.D * 0.42)
  context.save()
  context.globalCompositeOperation = 'lighter'
  if (geometry.reinforced) {
    context.strokeStyle = 'rgba(16, 185, 129, 0.48)'
    context.lineWidth = 8 + edge.D * 6
  } else {
    const glow = context.createLinearGradient(from.x, from.y, to.x, to.y)
    glow.addColorStop(0, `rgba(56, 189, 248, ${0.16 + intensity * 0.12})`)
    glow.addColorStop(1, `rgba(251, 191, 36, ${0.16 + intensity * 0.12})`)
    context.strokeStyle = glow
    context.lineWidth = 6 + edge.D * 6
  }
  context.stroke()
  context.restore()

  context.beginPath()
  context.moveTo(from.x, from.y)
  context.quadraticCurveTo(control.x, control.y, to.x, to.y)
  if (geometry.reinforced) {
    context.strokeStyle = '#10b981'
  } else {
    const core = context.createLinearGradient(from.x, from.y, to.x, to.y)
    core.addColorStop(0, '#38bdf8')
    core.addColorStop(1, '#fbbf24')
    context.strokeStyle = core
  }
  context.lineWidth = 1.6 + edge.D * 4
  context.globalCompositeOperation = 'source-over'
  context.stroke()
}

function quadraticPoint(from: Point, control: Point, to: Point, t: number): Point {
  const inverse = 1 - t
  return {
    x: inverse * inverse * from.x + 2 * inverse * t * control.x + t * t * to.x,
    y: inverse * inverse * from.y + 2 * inverse * t * control.y + t * t * to.y,
  }
}

export function NetworkCanvas({
  network,
  visibleEdges,
  cityId,
  cityCenter,
  cityZoom,
  mode,
  tool,
  hazard,
  disasterRevision,
  onDisaster,
  onCut,
}: NetworkCanvasProps) {
  const mapElementRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const labelLayerRef = useRef<L.TileLayer | null>(null)
  const cityCenterRef = useRef(cityCenter)
  const cityZoomRef = useRef(cityZoom)
  const networkRef = useRef(network)
  const edgesRef = useRef(visibleEdges)
  const modeRef = useRef(mode)
  const toolRef = useRef(tool)
  const hazardRef = useRef(hazard)
  const disasterRevisionRef = useRef(disasterRevision)
  const disasterConductivityRef = useRef<Map<string, number> | null>(null)
  const reinforcedEdgesRef = useRef(new Set<string>())
  const callbacksRef = useRef({ onDisaster, onCut })
  const [basemap, setBasemap] = useState<Basemap>('dark')
  const [panUnlocked, setPanUnlocked] = useState(false)

  useEffect(() => {
    if (disasterRevision !== disasterRevisionRef.current) {
      disasterConductivityRef.current = new Map(
        networkRef.current.edges.map((edge) => [`${edge.a}:${edge.b}`, edge.D]),
      )
      reinforcedEdgesRef.current.clear()
      disasterRevisionRef.current = disasterRevision
    }
    if (!hazard) {
      disasterConductivityRef.current = null
      reinforcedEdgesRef.current.clear()
    } else if (disasterConductivityRef.current) {
      for (const edge of network.edges) {
        const before = disasterConductivityRef.current.get(`${edge.a}:${edge.b}`) ?? 0
        if (!edge.severed && !edge.pruned && edge.D > before + 0.005) {
          reinforcedEdgesRef.current.add(`${edge.a}:${edge.b}`)
        }
      }
    }
    networkRef.current = network
    edgesRef.current = visibleEdges
    modeRef.current = mode
    toolRef.current = tool
    hazardRef.current = hazard
    callbacksRef.current = { onDisaster, onCut }
    cityCenterRef.current = cityCenter
    cityZoomRef.current = cityZoom
  }, [network, visibleEdges, mode, tool, hazard, disasterRevision, onDisaster, onCut, cityCenter, cityZoom])

  useEffect(() => {
    const element = mapElementRef.current
    if (!element) return

    const map = L.map(element, {
      center: cityCenterRef.current,
      zoom: cityZoomRef.current,
      maxZoom: 16,
      zoomControl: false,
      attributionControl: true,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      touchZoom: false,
      boxZoom: false,
      keyboard: false,
      fadeAnimation: false,
      zoomAnimation: false,
      markerZoomAnimation: false,
    })
    map.attributionControl.setPrefix('')
    mapRef.current = map
    let shockwave: Shockwave | null = null
    const tiles = L.tileLayer(DARK_TILES, {
      maxZoom: 16,
      attribution: 'Tiles &copy; Esri — Sources: Esri, HERE, Garmin, OpenStreetMap contributors, and the GIS user community',
    }).addTo(map)
    tileLayerRef.current = tiles
    labelLayerRef.current = L.tileLayer(DARK_LABEL_TILES, { maxZoom: 16 }).addTo(map)

    let nodePoints = new Map<string, Point>()
    let projectionDirty = true
    const projectNodes = () => {
      nodePoints = new Map(networkRef.current.nodes.map((node) => {
        const point = map.latLngToContainerPoint([node.lat, node.lng])
        return [node.id, { x: point.x, y: point.y }]
      }))
      projectionDirty = true
    }
    const project = (latitude: number, longitude: number): Point => {
      const point = map.latLngToContainerPoint([latitude, longitude])
      return { x: point.x, y: point.y }
    }
    const interact = (point: Point, latitude: number, longitude: number) => {
      if (toolRef.current === 'disaster') {
        callbacksRef.current.onDisaster(latitude, longitude, 0.35)
        return
      }
      if (toolRef.current !== 'cut') return

      const nodesById = new Map(networkRef.current.nodes.map((node) => [node.id, node]))
      let closest: { edge: CityEdge; distance: number } | null = null
      for (const edge of edgesRef.current) {
        const a = nodesById.get(edge.a)
        const b = nodesById.get(edge.b)
        if (!a?.alive || !b?.alive || edge.severed || edge.pruned) continue
        const from = project(a.lat, a.lng)
        const to = project(b.lat, b.lng)
        const dx = to.x - from.x
        const dy = to.y - from.y
        const lengthSquared = dx * dx + dy * dy
        const t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / Math.max(1, lengthSquared)))
        const distance = Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy))
        if (!closest || distance < closest.distance) closest = { edge, distance }
      }
      if (closest && closest.distance < 18) callbacksRef.current.onCut(closest.edge)
    }
    const onMapClick = (event: L.LeafletMouseEvent) => {
      if (toolRef.current === 'disaster') {
        shockwave = { x: event.containerPoint.x, y: event.containerPoint.y, age: 0 }
      }
      interact(
        { x: event.containerPoint.x, y: event.containerPoint.y },
        event.latlng.lat,
        event.latlng.lng,
      )
    }
    const onMapChanged = () => projectNodes()
    map.on('move zoom resize', onMapChanged)
    map.on('click', onMapClick)
    map.whenReady(projectNodes)

    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) {
      map.remove()
      mapRef.current = null
      labelLayerRef.current = null
      return
    }

    let width = 0
    let height = 0
    let animationFrame = 0
    let lastTimestamp = 0
    let frame = 0
    let cachedNetwork: NetworkState | null = null
    let cachedEdges: CityEdge[] | null = null
    let cachedMode: NetworkMode | null = null
    let cachedWidth = -1
    let cachedHeight = -1
    let edgeGeometry: Array<EdgeGeometry | null> = []
    let activeEdgeIndices: number[] = []
    let activeNodes: CityNode[] = []
    const particles: Particle[] = Array.from({ length: PARTICLE_COUNT }, () => ({
      edgeIndex: Math.floor(Math.random() * Math.max(1, edgesRef.current.length)),
      position: Math.random(),
      speed: 0.06 + Math.random() * 0.09,
      size: 0.65 + Math.random() * 0.7,
    }))

    const resize = () => {
      const bounds = canvas.getBoundingClientRect()
      const lowPowerDevice = (navigator.hardwareConcurrency || 4) <= 4
      const ratio = Math.min(window.devicePixelRatio || 1, lowPowerDevice ? 1 : 1.5)
      width = bounds.width
      height = bounds.height
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      map.invalidateSize({ pan: false, debounceMoveend: true })
      cachedWidth = -1
      cachedHeight = -1
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    projectNodes()

    const handleCanvasClick = (event: MouseEvent) => {
      const bounds = canvas.getBoundingClientRect()
      const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
      const latlng = map.containerPointToLatLng([point.x, point.y])
      if (toolRef.current === 'disaster') shockwave = { ...point, age: 0 }
      interact(point, latlng.lat, latlng.lng)
    }
    canvas.addEventListener('click', handleCanvasClick)

    const render = (timestamp: number) => {
      animationFrame = window.requestAnimationFrame(render)
      if (timestamp - lastTimestamp < 1000 / 60) return
      lastTimestamp = timestamp
      frame += 1
      const current = networkRef.current
      const currentEdges = edgesRef.current
      const currentMode = modeRef.current

      if (
        projectionDirty
        || current !== cachedNetwork
        || currentEdges !== cachedEdges
        || currentMode !== cachedMode
        || width !== cachedWidth
        || height !== cachedHeight
      ) {
        activeNodes = current.nodes.filter((node) => node.alive)
        const nodesById = new Map(current.nodes.map((node) => [node.id, node]))
        edgeGeometry = currentEdges.map((edge) => {
          const a = nodesById.get(edge.a)
          const b = nodesById.get(edge.b)
          const reinforced = currentMode === 'bio'
            && reinforcedEdgesRef.current.has(`${edge.a}:${edge.b}`)
          return edge.severed || edge.pruned || !a?.alive || !b?.alive
            ? null
            : makeEdgeGeometry(edge, a, b, nodePoints, currentMode, reinforced)
        })
        activeEdgeIndices = edgeGeometry.flatMap((geometry, index) => geometry ? [index] : [])
        cachedNetwork = current
        cachedEdges = currentEdges
        cachedMode = currentMode
        cachedWidth = width
        cachedHeight = height
        projectionDirty = false
      }

      context.clearRect(0, 0, width, height)
      for (const geometry of edgeGeometry) {
        if (geometry) drawEdge(context, geometry, currentMode)
      }

      if (currentMode === 'bio' && activeEdgeIndices.length > 0) {
        const warmPath = new Path2D()
        const brightPath = new Path2D()
        const emeraldPath = new Path2D()
        for (const particle of particles) {
          let geometry = edgeGeometry[particle.edgeIndex]
          if (!geometry) {
            particle.edgeIndex = activeEdgeIndices[Math.floor(Math.random() * activeEdgeIndices.length)] ?? 0
            particle.position = Math.random()
            geometry = edgeGeometry[particle.edgeIndex]
          }
          if (!geometry) continue
          let edge = geometry.edge
          particle.position += particle.speed
            * (0.25 + Math.min(1.7, Math.abs(edge.flux) * 16))
            * (geometry.reinforced ? 2.4 : 1)
            / 60
          if (particle.position >= 1) {
            particle.edgeIndex = activeEdgeIndices[Math.floor(Math.random() * activeEdgeIndices.length)] ?? 0
            particle.position = 0
            geometry = edgeGeometry[particle.edgeIndex]
            if (!geometry) continue
            edge = geometry.edge
          }
          if (Math.abs(edge.flux) < 0.0007 && particle.size > 1.1) continue
          const progress = edge.flux < 0 ? 1 - particle.position : particle.position
          const point = quadraticPoint(geometry.from, geometry.control, geometry.to, progress)
          const path = geometry.reinforced
            ? emeraldPath
            : Math.abs(edge.flux) > 0.025 ? brightPath : warmPath
          const size = particle.size * (geometry.reinforced ? 2 : 1.4)
          path.rect(point.x, point.y, size, size)
        }
        context.save()
        context.globalCompositeOperation = 'lighter'
        context.globalAlpha = 0.72
        context.fillStyle = '#d1d88a'
        context.fill(warmPath)
        context.fillStyle = '#f2b35e'
        context.fill(brightPath)
        context.globalAlpha = 0.98
        context.fillStyle = '#10b981'
        context.fill(emeraldPath)
        context.restore()
      }

      const currentHazard = hazardRef.current
      if (currentHazard) {
        const center = project(currentHazard.center[0], currentHazard.center[1])
        const north = project(currentHazard.center[0] + currentHazard.radius / 111.32, currentHazard.center[1])
        const radius = Math.max(18, Math.hypot(north.x - center.x, north.y - center.y))
        const pulse = 0.5 + Math.sin(timestamp / 260) * 0.5
        context.beginPath()
        context.arc(center.x, center.y, radius, 0, Math.PI * 2)
        context.fillStyle = `rgba(157, 41, 36, ${0.08 + pulse * 0.07})`
        context.fill()
        context.strokeStyle = `rgba(218, 91, 67, ${0.48 + pulse * 0.38})`
        context.lineWidth = 1.5
        context.setLineDash([5, 4])
        context.stroke()
        context.setLineDash([])
        context.fillStyle = '#e9a293'
        context.font = 'bold 9px ui-monospace, monospace'
        context.fillText('CRITICAL FAULT: SUBSTATIONS OFFLINE', center.x - 86, center.y - radius - 10)
      }

      for (const node of activeNodes) {
        const point = nodePoints.get(node.id)
        if (!point) continue
        const isHub = Boolean(node.hub)
        const isSource = node.id === current.sourceId
        const isSink = node.id === current.sinkId
        const radius = isHub ? 3.2 : 2
        context.beginPath()
        context.arc(point.x, point.y, radius + (isSource && frame % 50 < 25 ? 1.5 : 0), 0, Math.PI * 2)
        context.fillStyle = isSource ? '#f2b35e' : isSink ? '#d17b4b' : isHub ? '#e6dfc9' : 'rgba(190, 188, 155, .9)'
        context.fill()
        if (isHub) {
          context.fillStyle = 'rgba(224, 214, 188, .9)'
          context.font = '9px ui-monospace, monospace'
          const alignRight = point.x > width - 110
          context.textAlign = alignRight ? 'right' : 'left'
          context.fillText(node.name, point.x + (alignRight ? -8 : 8), point.y - 7)
          context.textAlign = 'left'
        }
      }

      if (shockwave) {
        shockwave.age += 1 / 60
        const radius = shockwave.age * 180
        context.beginPath()
        context.arc(shockwave.x, shockwave.y, radius, 0, Math.PI * 2)
        context.strokeStyle = `rgba(218, 91, 67, ${Math.max(0, 0.74 - shockwave.age * 0.45)})`
        context.lineWidth = 2
        context.stroke()
        if (shockwave.age > 1.7) shockwave = null
      }
    }

    animationFrame = window.requestAnimationFrame(render)
    return () => {
      window.cancelAnimationFrame(animationFrame)
      observer.disconnect()
      canvas.removeEventListener('click', handleCanvasClick)
      map.off('move zoom resize', onMapChanged)
      map.off('click', onMapClick)
      map.remove()
      mapRef.current = null
      tileLayerRef.current = null
      labelLayerRef.current = null
    }
  }, [])

  useEffect(() => {
    mapRef.current?.setView(cityCenter, cityZoom, { animate: false })
  }, [cityId, cityCenter, cityZoom])

  useEffect(() => {
    const map = mapRef.current
    const element = canvasRef.current
    if (!map || !element) return
    if (panUnlocked) {
      map.dragging.enable()
      map.scrollWheelZoom.enable()
      map.doubleClickZoom.enable()
      map.touchZoom.enable()
      element.style.pointerEvents = 'none'
    } else {
      map.dragging.disable()
      map.scrollWheelZoom.disable()
      map.doubleClickZoom.disable()
      map.touchZoom.disable()
      element.style.pointerEvents = 'auto'
    }
  }, [panUnlocked])

  useEffect(() => {
    const map = mapRef.current
    const previousLayer = tileLayerRef.current
    if (!map || !previousLayer) return
    const maxZoom = basemap === 'dark' ? 16 : 19
    map.setMaxZoom(maxZoom)
    if (map.getZoom() > maxZoom) map.setZoom(maxZoom, { animate: false })
    previousLayer.remove()
    labelLayerRef.current?.remove()
    tileLayerRef.current = L.tileLayer(basemap === 'dark' ? DARK_TILES : SATELLITE_TILES, {
      className: basemap === 'satellite' ? 'satellite-tiles' : '',
      maxZoom,
      attribution: 'Tiles &copy; Esri — Sources: Esri, HERE, Garmin, OpenStreetMap contributors, Maxar, Earthstar Geographics, and the GIS user community',
    }).addTo(map)
    if (basemap === 'dark') {
      labelLayerRef.current = L.tileLayer(DARK_LABEL_TILES, { maxZoom: 16 }).addTo(map)
    } else {
      labelLayerRef.current = null
    }
  }, [basemap])

  return (
    <div className="network-map-stage">
      <div ref={mapElementRef} className="leaflet-map" aria-label={`${cityId} geographic base map`} />
      <canvas
        ref={canvasRef}
        className="network-canvas"
        aria-label="Interactive city infrastructure network simulation"
        style={{ pointerEvents: panUnlocked ? 'none' : 'auto' }}
      />
      <div className="map-zoom-controls" role="group" aria-label="Map zoom">
        <button
          type="button"
          className="map-tool-button map-zoom-button"
          onClick={() => mapRef.current?.zoomIn(1)}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <Plus size={15} />
        </button>
        <button
          type="button"
          className="map-tool-button map-zoom-button"
          onClick={() => mapRef.current?.zoomOut(1)}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <Minus size={15} />
        </button>
      </div>
      <div className="map-tools" role="group" aria-label="Map controls">
        <button
          type="button"
          className="map-tool-button"
          onClick={() => setBasemap((current) => current === 'dark' ? 'satellite' : 'dark')}
          aria-label={basemap === 'dark' ? 'Switch to satellite imagery' : 'Switch to dark vector map'}
          title={basemap === 'dark' ? 'Switch to satellite imagery' : 'Switch to dark vector map'}
        >
          <Layers3 size={14} />{basemap === 'dark' ? 'Satellite' : 'Dark map'}
        </button>
        <button
          type="button"
          className={`map-tool-button${panUnlocked ? ' active' : ''}`}
          onClick={() => setPanUnlocked((current) => !current)}
          aria-pressed={panUnlocked}
          aria-label={panUnlocked ? 'Lock map pan and zoom' : 'Unlock map pan and zoom'}
          title={panUnlocked ? 'Lock map pan and zoom' : 'Unlock map pan and zoom'}
        >
          {panUnlocked ? <Move size={14} /> : <LockKeyhole size={14} />}
          {panUnlocked ? 'Map unlocked' : 'Unlock map'}
        </button>
      </div>
    </div>
  )
}
