export interface CityNode {
  id: string
  name: string
  lat: number
  lng: number
  pressure: number
  alive: boolean
  hub?: boolean
}

export interface CityEdge {
  a: string
  b: string
  length: number
  D: number
  flux: number
  severed: boolean
  pruned?: boolean
  baseD?: number
}

export interface TerrainLayer {
  rivers: Array<{ points: Array<[number, number]> }>
  bridges: Array<[number, number]>
}

export interface NetworkState {
  nodes: CityNode[]
  edges: CityEdge[]
  sourceId: string | null
  sinkId: string | null
  terrain?: TerrainLayer
}

export interface StressTestResult {
  iterations: number
  bioSurvival: number
  mstSurvival: number
  bioCost: number
  mstCost: number
}

export interface SolverOptions {
  mu: number
  gamma: number
  dt?: number
  pairCount?: number
  iterations?: number
}

export const CABLE_COST_PER_KM = 420_000

function distanceKm(a: Pick<CityNode, 'lat' | 'lng'>, b: Pick<CityNode, 'lat' | 'lng'>): number {
  const radians = Math.PI / 180
  const latitudeDelta = (b.lat - a.lat) * radians
  const longitudeDelta = (b.lng - a.lng) * radians
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(longitudeDelta / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
}

function coordinateDistanceKm(a: [number, number], b: [number, number]): number {
  return distanceKm({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] })
}

function crossingPoint(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number],
): [number, number] | null {
  const abX = b[0] - a[0]
  const abY = b[1] - a[1]
  const cdX = d[0] - c[0]
  const cdY = d[1] - c[1]
  const denominator = abX * cdY - abY * cdX
  if (Math.abs(denominator) < 1e-9) return null
  const acX = c[0] - a[0]
  const acY = c[1] - a[1]
  const t = (acX * cdY - acY * cdX) / denominator
  const u = (acX * abY - acY * abX) / denominator
  if (t < 0 || t > 1 || u < 0 || u > 1) return null
  return [a[0] + t * abX, a[1] + t * abY]
}

function terrainLength(
  from: CityNode,
  to: CityNode,
  terrain?: TerrainLayer,
): number {
  const a: [number, number] = [from.lat, from.lng]
  const b: [number, number] = [to.lat, to.lng]
  let multiplier = 1
  for (const river of terrain?.rivers ?? []) {
    let needsPenalty = false
    for (let index = 1; index < river.points.length; index += 1) {
      const crossing = crossingPoint(a, b, river.points[index - 1]!, river.points[index]!)
      if (!crossing) continue
      const hasBridge = (terrain?.bridges ?? []).some((bridge) => (
        coordinateDistanceKm(crossing, bridge) <= 0.7
      ))
      if (!hasBridge) needsPenalty = true
    }
    if (needsPenalty) multiplier *= 3.5
  }
  return distanceKm(from, to) * multiplier
}

export function createNetwork(nodes: CityNode[], terrain?: TerrainLayer): NetworkState {
  const aliveNodes = nodes.filter((node) => node.alive)
  const candidates = new Map<string, CityEdge>()

  for (const node of aliveNodes) {
    const nearest = aliveNodes
      .filter((other) => other.id !== node.id)
      .map((other) => ({ node: other, distance: terrainLength(node, other, terrain) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 5)

    for (const { node: other, distance: length } of nearest) {
      const [a, b] = [node.id, other.id].sort()
      const key = `${a}:${b}`
      if (!candidates.has(key)) {
        candidates.set(key, {
          a,
          b,
          length,
          D: 0.38 + Math.random() * 0.22,
          baseD: 0.38,
          flux: 0,
          severed: false,
          pruned: false,
        })
      }
    }
  }

  const edges = [...candidates.values()]
  const mst = computeKruskalMST(aliveNodes, edges)
  const existing = new Set(edges.map((edge) => `${edge.a}:${edge.b}`))
  for (const edge of mst) {
    const key = `${edge.a}:${edge.b}`
    if (!existing.has(key)) edges.push(edge)
  }

  return {
    nodes: nodes.map((node) => ({ ...node, pressure: 0, alive: true })),
    edges,
    sourceId: null,
    sinkId: null,
    terrain,
  }
}

export function computeKruskalMST(nodes: CityNode[], edges: CityEdge[]): CityEdge[] {
  const alive = nodes.filter((node) => node.alive)
  const parent = new Map(alive.map((node) => [node.id, node.id]))
  const rank = new Map(alive.map((node) => [node.id, 0]))

  const find = (id: string): string => {
    const root = parent.get(id)
    if (root === undefined) return id
    if (root === id) return id
    const representative = find(root)
    parent.set(id, representative)
    return representative
  }

  const union = (left: string, right: string): boolean => {
    const rootA = find(left)
    const rootB = find(right)
    if (rootA === rootB) return false
    const rankA = rank.get(rootA) ?? 0
    const rankB = rank.get(rootB) ?? 0
    if (rankA < rankB) parent.set(rootA, rootB)
    else if (rankA > rankB) parent.set(rootB, rootA)
    else {
      parent.set(rootB, rootA)
      rank.set(rootA, rankA + 1)
    }
    return true
  }

  const aliveIds = new Set(alive.map((node) => node.id))
  const sorted = edges
    .filter((edge) => !edge.severed && !edge.pruned && aliveIds.has(edge.a) && aliveIds.has(edge.b))
    .slice()
    .sort((a, b) => a.length - b.length)
  const result: CityEdge[] = []

  for (const edge of sorted) {
    if (union(edge.a, edge.b)) {
      result.push({ ...edge, D: 0.56, baseD: 0.56, flux: 0, severed: false })
      if (result.length === Math.max(0, alive.length - 1)) break
    }
  }
  return result
}

function connectedComponent(
  nodes: CityNode[],
  edges: CityEdge[],
  startId: string,
): Set<string> {
  const adjacency = new Map<string, string[]>()
  for (const node of nodes) if (node.alive) adjacency.set(node.id, [])
  for (const edge of edges) {
    if (!edge.severed && adjacency.has(edge.a) && adjacency.has(edge.b)) {
      adjacency.get(edge.a)?.push(edge.b)
      adjacency.get(edge.b)?.push(edge.a)
    }
  }

  const visited = new Set([startId])
  const queue = [startId]
  while (queue.length) {
    const current = queue.shift()
    if (!current) continue
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor)
        queue.push(neighbor)
      }
    }
  }
  return visited
}

export function tickPhysarum(state: NetworkState, options: SolverOptions): NetworkState {
  const aliveNodes = state.nodes.filter((node) => node.alive)
  const aliveIds = new Set(aliveNodes.map((node) => node.id))
  const workingEdges = state.edges.map((edge) => ({ ...edge }))
  const componentParent = new Map(aliveNodes.map((node) => [node.id, node.id]))
  const findComponent = (id: string): string => {
    const parent = componentParent.get(id)
    if (!parent || parent === id) return id
    const root = findComponent(parent)
    componentParent.set(id, root)
    return root
  }
  const joinComponents = (a: string, b: string): boolean => {
    const rootA = findComponent(a)
    const rootB = findComponent(b)
    if (rootA === rootB) return false
    componentParent.set(rootB, rootA)
    return true
  }

  for (const edge of workingEdges) {
    if (!edge.severed && !edge.pruned && aliveIds.has(edge.a) && aliveIds.has(edge.b)) {
      joinComponents(edge.a, edge.b)
    }
  }
  const dormantCandidates = workingEdges
    .filter((edge) => edge.pruned && !edge.severed && aliveIds.has(edge.a) && aliveIds.has(edge.b))
    .sort((a, b) => a.length - b.length)
  for (const edge of dormantCandidates) {
    if (!joinComponents(edge.a, edge.b)) continue
    edge.pruned = false
    edge.D = 0.12
  }

  const existingEdgeKeys = new Set(workingEdges.map((edge) => `${edge.a}:${edge.b}`))
  const bridgeCandidates: Array<{ a: CityNode; b: CityNode; length: number; key: string }> = []
  for (let first = 0; first < aliveNodes.length; first += 1) {
    const a = aliveNodes[first]
    if (!a) continue
    for (let second = first + 1; second < aliveNodes.length; second += 1) {
      const b = aliveNodes[second]
      if (!b) continue
      const [edgeA, edgeB] = [a.id, b.id].sort()
      const key = `${edgeA}:${edgeB}`
      if (existingEdgeKeys.has(key)) continue
      bridgeCandidates.push({ a, b, length: terrainLength(a, b, state.terrain), key })
    }
  }
  bridgeCandidates.sort((a, b) => a.length - b.length)
  for (const candidate of bridgeCandidates) {
    if (!joinComponents(candidate.a.id, candidate.b.id)) continue
    workingEdges.push({
      a: candidate.a.id < candidate.b.id ? candidate.a.id : candidate.b.id,
      b: candidate.a.id < candidate.b.id ? candidate.b.id : candidate.a.id,
      length: candidate.length,
      D: 0.12,
      baseD: 0.12,
      flux: 0,
      severed: false,
      pruned: false,
    })
    existingEdgeKeys.add(candidate.key)
    if (new Set(aliveNodes.map((node) => findComponent(node.id))).size === 1) break
  }

  const usableEdges = workingEdges.filter(
    (edge) => !edge.severed && !edge.pruned && aliveIds.has(edge.a) && aliveIds.has(edge.b),
  )
  if (aliveNodes.length < 2 || usableEdges.length === 0) return state

  const activeAdjacency = new Map(aliveNodes.map((node) => [node.id, [] as string[]]))
  const pressureNeighbors = new Map(aliveNodes.map((node) => [node.id, [] as Array<{ id: string; conductance: number }>]))
  const edgeConductance = new Map<CityEdge, number>()
  for (const edge of usableEdges) {
    activeAdjacency.get(edge.a)?.push(edge.b)
    activeAdjacency.get(edge.b)?.push(edge.a)
    const conductance = Math.max(0.0001, edge.D) / Math.max(0.0001, edge.length)
    edgeConductance.set(edge, conductance)
    pressureNeighbors.get(edge.a)?.push({ id: edge.b, conductance })
    pressureNeighbors.get(edge.b)?.push({ id: edge.a, conductance })
  }
  const candidates = aliveNodes.filter((node) => (activeAdjacency.get(node.id)?.length ?? 0) > 0)
  if (candidates.length < 2) return state

  const fluxSums = new Map(usableEdges.map((edge) => [edge, 0]))
  const pressureSums = new Map(aliveNodes.map((node) => [node.id, 0]))
  let solvedPairs = 0
  let lastPair: [string, string] | null = null
  const pairCount = Math.max(1, options.pairCount ?? 3)

  for (let pair = 0; pair < pairCount; pair += 1) {
    const source = candidates[Math.floor(Math.random() * candidates.length)]
    if (!source) continue
    const component = connectedComponent(aliveNodes, usableEdges, source.id)
    const sinks = candidates.filter((node) => node.id !== source.id && component.has(node.id))
    if (sinks.length === 0) continue
    const sink = sinks[Math.floor(Math.random() * sinks.length)]
    if (!sink) continue

    const pressure = new Map(aliveNodes.map((node) => [node.id, 0]))
    pressure.set(source.id, 1)
    pressure.set(sink.id, 0)

    for (let iteration = 0; iteration < (options.iterations ?? 12); iteration += 1) {
      for (const node of aliveNodes) {
        if (node.id === source.id || node.id === sink.id) continue
        let weightedPressure = 0
        let totalConductance = 0
        for (const neighbor of pressureNeighbors.get(node.id) ?? []) {
          weightedPressure += neighbor.conductance * (pressure.get(neighbor.id) ?? 0)
          totalConductance += neighbor.conductance
        }
        if (totalConductance > 0) pressure.set(node.id, weightedPressure / totalConductance)
      }
    }

    for (const edge of usableEdges) {
      const flow = (edgeConductance.get(edge) ?? 0)
        * ((pressure.get(edge.a) ?? 0) - (pressure.get(edge.b) ?? 0))
      fluxSums.set(edge, (fluxSums.get(edge) ?? 0) + flow)
    }
    for (const node of aliveNodes) {
      pressureSums.set(node.id, (pressureSums.get(node.id) ?? 0) + (pressure.get(node.id) ?? 0))
    }
    solvedPairs += 1
    lastPair = [source.id, sink.id]
  }

  if (solvedPairs === 0) return state
  const dt = options.dt ?? 0.12
  const mu = Math.max(0.1, options.mu)
  const gamma = Math.max(0, options.gamma)
  const updatedEdges = workingEdges.map((edge) => {
    if (edge.severed || edge.pruned || !aliveIds.has(edge.a) || !aliveIds.has(edge.b)) {
      return { ...edge, flux: 0 }
    }
    const flux = (fluxSums.get(edge) ?? 0) / solvedPairs
    const magnitude = Math.abs(flux)
    const reinforcement = Math.pow(magnitude, mu) / (1 + Math.pow(magnitude, mu))
    const updated = Math.max(0, Math.min(1.5, edge.D + dt * (reinforcement - gamma * edge.D)))
    if (updated < 0.08) return { ...edge, D: updated, flux, pruned: false }
    return { ...edge, D: updated, flux, pruned: false }
  })

  const retained = updatedEdges.filter((edge) => (
    !edge.severed && !edge.pruned && aliveIds.has(edge.a) && aliveIds.has(edge.b)
  ))
  const adjacency = new Map(aliveNodes.map((node) => [node.id, [] as string[]]))
  for (const edge of retained) {
    adjacency.get(edge.a)?.push(edge.b)
    adjacency.get(edge.b)?.push(edge.a)
  }
  const visited = new Set<string>()
  let componentCount = 0
  for (const node of aliveNodes) {
    if (visited.has(node.id)) continue
    componentCount += 1
    const queue = [node.id]
    visited.add(node.id)
    for (let index = 0; index < queue.length; index += 1) {
      for (const neighbor of adjacency.get(queue[index] ?? '') ?? []) {
        if (visited.has(neighbor)) continue
        visited.add(neighbor)
        queue.push(neighbor)
      }
    }
  }
  const forestEdgeCount = Math.max(0, aliveNodes.length - componentCount)
  const redundancyReserve = Math.min(4, Math.max(0, retained.length - forestEdgeCount))
  const minimumActiveEdges = forestEdgeCount + redundancyReserve
  const lowConductivityEdges = retained
    .filter((edge) => edge.D < 0.08)
    .sort((a, b) => a.D - b.D)
  const prunedIds = new Set<string>()

  for (const candidate of lowConductivityEdges) {
    if (retained.length <= minimumActiveEdges) break
    const remainingAdjacency = new Map(aliveNodes.map((node) => [node.id, [] as string[]]))
    for (const edge of retained) {
      if (edge === candidate) continue
      remainingAdjacency.get(edge.a)?.push(edge.b)
      remainingAdjacency.get(edge.b)?.push(edge.a)
    }
    const queue = [candidate.a]
    const seen = new Set(queue)
    for (let index = 0; index < queue.length; index += 1) {
      for (const neighbor of remainingAdjacency.get(queue[index] ?? '') ?? []) {
        if (seen.has(neighbor)) continue
        seen.add(neighbor)
        queue.push(neighbor)
      }
    }
    if (seen.has(candidate.b)) {
      prunedIds.add(`${candidate.a}:${candidate.b}`)
      retained.splice(retained.indexOf(candidate), 1)
    } else {
      candidate.D = 0.08
    }
  }

  const edges = updatedEdges.map((edge) => (
    prunedIds.has(`${edge.a}:${edge.b}`)
      ? { ...edge, D: 0, flux: 0, pruned: true }
      : edge
  ))

  const nodes = state.nodes.map((node) => ({
    ...node,
    pressure: node.alive ? (pressureSums.get(node.id) ?? 0) / solvedPairs : 0,
  }))

  return {
    ...state,
    nodes,
    edges,
    sourceId: lastPair?.[0] ?? state.sourceId,
    sinkId: lastPair?.[1] ?? state.sinkId,
  }
}

export function severEdge(state: NetworkState, target: Pick<CityEdge, 'a' | 'b'>): NetworkState {
  return {
    ...state,
    edges: state.edges.map((edge) =>
      edge.a === target.a && edge.b === target.b ? { ...edge, severed: true, flux: 0 } : edge,
    ),
  }
}

export function destroyAt(
  state: NetworkState,
  latitude: number,
  longitude: number,
  radius: number,
): NetworkState {
  const nodes = state.nodes.map((node) => {
    if (!node.alive || distanceKm(node, { lat: latitude, lng: longitude }) > radius) return node
    return { ...node, alive: false, pressure: 0 }
  })
  const deadIds = new Set(nodes.filter((node) => !node.alive).map((node) => node.id))
  const edges = state.edges.map((edge) => (
    deadIds.has(edge.a) || deadIds.has(edge.b) ? { ...edge, severed: true, flux: 0 } : edge
  ))
  return { ...state, nodes, edges }
}

export function totalCableCost(edges: CityEdge[], mode: 'bio' | 'mst'): number {
  const active = edges.filter((edge) => !edge.severed && !edge.pruned)
  const kilometers = active.reduce((sum, edge) => sum + edge.length, 0)
  if (mode === 'mst') return kilometers * CABLE_COST_PER_KM
  return active.reduce((sum, edge) => sum + edge.length * CABLE_COST_PER_KM * (0.72 + edge.D * 0.28), 0)
}

export function computeNetworkResilience(nodes: CityNode[], edges: CityEdge[]): number {
  const active = nodes.filter((node) => node.alive)
  if (active.length < 2) return active.length === 1 ? 100 : 0
  const ids = new Set(active.map((node) => node.id))
  const usable = edges.filter((edge) => !edge.severed && !edge.pruned && ids.has(edge.a) && ids.has(edge.b))
  const adjacency = new Map(active.map((node) => [node.id, [] as string[]]))
  for (const edge of usable) {
    adjacency.get(edge.a)?.push(edge.b)
    adjacency.get(edge.b)?.push(edge.a)
  }

  let reachablePairs = 0
  const visited = new Set<string>()
  const totalPairs = active.length * (active.length - 1)
  for (const node of active) {
    if (visited.has(node.id)) continue
    const component = [node.id]
    visited.add(node.id)
    for (let index = 0; index < component.length; index += 1) {
      for (const neighbor of adjacency.get(component[index] ?? '') ?? []) {
        if (visited.has(neighbor)) continue
        visited.add(neighbor)
        component.push(neighbor)
      }
    }
    reachablePairs += component.length * (component.length - 1)
  }
  return (reachablePairs / totalPairs) * 100
}

export function runMonteCarloStressTest(
  bioEdges: CityEdge[],
  mstEdges: CityEdge[],
  nodes: CityNode[],
  iterations = 100,
  random: () => number = Math.random,
): StressTestResult {
  const trials = Math.max(1, Math.floor(iterations))
  const activeNodes = nodes.filter((node) => node.alive)
  const bioAvailable = bioEdges.filter((edge) => !edge.severed && !edge.pruned)
  const mstAvailable = mstEdges.filter((edge) => !edge.severed && !edge.pruned)
  let bioReachability = 0
  let mstReachability = 0

  for (let trial = 0; trial < trials; trial += 1) {
    const bioDestroyed = Math.round(bioAvailable.length * 0.15)
    const mstDestroyed = Math.round(mstAvailable.length * 0.15)
    const bioFailed = new Set<number>()
    const mstFailed = new Set<number>()
    while (bioFailed.size < bioDestroyed) bioFailed.add(Math.floor(random() * bioAvailable.length))
    while (mstFailed.size < mstDestroyed) mstFailed.add(Math.floor(random() * mstAvailable.length))

    bioReachability += computeNetworkResilience(
      activeNodes,
      bioAvailable.map((edge, index) => ({ ...edge, severed: bioFailed.has(index) })),
    )
    mstReachability += computeNetworkResilience(
      activeNodes,
      mstAvailable.map((edge, index) => ({ ...edge, severed: mstFailed.has(index) })),
    )
  }

  return {
    iterations: trials,
    bioSurvival: bioReachability / trials,
    mstSurvival: mstReachability / trials,
    bioCost: totalCableCost(bioEdges, 'bio'),
    mstCost: totalCableCost(mstEdges, 'mst'),
  }
}
