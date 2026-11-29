import type { CityNode } from '../physics/physarumEngine'

export type CityId = 'tbilisi' | 'tokyo'
export type GeoCoordinate = [latitude: number, longitude: number]

export interface CityPreset {
  id: CityId
  name: string
  country: string
  region: string
  coordinates: GeoCoordinate
  zoom: number
  nodes: CityNode[]
  map: CityMapData
  disasters: DisasterPreset[]
}

export interface MapPath {
  name: string
  points: GeoCoordinate[]
}

export interface CityMapData {
  rivers: MapPath[]
  bridges: GeoCoordinate[]
}

export interface DisasterPreset {
  id: string
  cityId: CityId
  title: string
  subtitle: string
  center: GeoCoordinate
  radius: number
}

function createNodes(hubs: Array<[string, number, number]>, seed: number): CityNode[] {
  return hubs.map(([name, lat, lng], index) => ({
    id: `${seed}-hub-${index}`,
    name,
    lat,
    lng,
    pressure: 0,
    alive: true,
    hub: true,
  }))
}

function addSecondaryNodes(nodes: CityNode[], coordinates: GeoCoordinate[], seed: number): CityNode[] {
  const secondary = coordinates.map(([lat, lng], index) => ({
    id: `${seed}-sub-${index}`,
    name: `Substation ${String(index + 1).padStart(2, '0')}`,
    lat,
    lng,
    pressure: 0,
    alive: true,
    hub: false,
  }))
  return [...nodes, ...secondary]
}

export const cityPresets: Record<CityId, CityPreset> = {
  tbilisi: {
    id: 'tbilisi',
    name: 'Tbilisi',
    country: 'Georgia',
    region: 'Caucasus network',
    coordinates: [41.7151, 44.8271],
    zoom: 12,
    nodes: addSecondaryNodes(createNodes([
      ['Vake', 41.7085, 44.7690],
      ['Saburtalo', 41.7255, 44.7565],
      ['Rustaveli', 41.7015, 44.7960],
      ['Didube', 41.7485, 44.7795],
      ['Gldani', 41.7925, 44.8155],
      ['Avlabari', 41.6925, 44.8145],
      ['Isani', 41.6855, 44.8415],
      ['Varketili', 41.6865, 44.8780],
      ['Tbilisi Airport', 41.6692, 44.9547],
      ['Ortachala', 41.6745, 44.8285],
      ['Dighomi', 41.7685, 44.7680],
      ['Nadzaladevi', 41.7430, 44.8050],
    ], 100), [
      [41.7079, 44.7849], [41.6956, 44.7900], [41.7107, 44.8001],
      [41.7132, 44.8022], [41.7204, 44.7995], [41.7502, 44.7793],
      [41.7851, 44.7581], [41.7821, 44.8260], [41.7980, 44.8230],
      [41.7390, 44.7230], [41.7290, 44.7350], [41.7275, 44.7655],
      [41.7250, 44.7770], [41.7170, 44.7820], [41.6940, 44.8010],
      [41.6970, 44.8090], [41.6910, 44.8120], [41.6880, 44.8250],
      [41.6830, 44.8470], [41.6800, 44.8740], [41.6870, 44.8680],
      [41.6720, 44.9330],
    ], 100),
    map: {
      rivers: [{
        name: 'Mtkvari / Kura',
        points: [
          [41.7770, 44.7280], [41.7670, 44.7540], [41.7530, 44.7720],
          [41.7410, 44.7830], [41.7270, 44.7920], [41.7150, 44.8000],
          [41.7050, 44.8070], [41.6960, 44.8160], [41.6860, 44.8260],
          [41.6770, 44.8390], [41.6710, 44.8560],
        ],
      }],
      bridges: [
        [41.7500, 44.7760], [41.7390, 44.7860], [41.7260, 44.7930],
        [41.7140, 44.8010], [41.7040, 44.8080], [41.6950, 44.8170],
        [41.6850, 44.8280], [41.6760, 44.8400],
      ],
    },
    disasters: [
      {
        id: 'vere-flood',
        cityId: 'tbilisi',
        title: '2015 Vere Valley Flood',
        subtitle: 'Vake–Saburtalo corridor collapse',
        center: [41.7140, 44.7750],
        radius: 1.2,
      },
      {
        id: 'central-fault',
        cityId: 'tbilisi',
        title: 'M6.2 Central Fault Earthquake',
        subtitle: 'Saburtalo–Didube corridor disruption',
        center: [41.7380, 44.7730],
        radius: 1.1,
      },
    ],
  },
  tokyo: {
    id: 'tokyo',
    name: 'Tokyo',
    country: 'Japan',
    region: 'Greater Tokyo network',
    coordinates: [35.6762, 139.6503],
    zoom: 11,
    nodes: addSecondaryNodes(createNodes([
      ['Shinjuku', 35.6938, 139.7034],
      ['Shibuya', 35.6580, 139.7016],
      ['Tokyo Station', 35.6812, 139.7671],
      ['Ueno', 35.7138, 139.7773],
      ['Ikebukuro', 35.7295, 139.7109],
      ['Shinagawa', 35.6284, 139.7387],
      ['Akihabara', 35.6984, 139.7731],
      ['Roppongi', 35.6627, 139.7310],
      ['Ginza', 35.6717, 139.7649],
      ['Yokohama', 35.4437, 139.6380],
      ['Asakusa', 35.7118, 139.7967],
      ['Haneda Airport', 35.5494, 139.7798],
    ], 200), [
      [35.7070, 139.6650], [35.7050, 139.6490], [35.6830, 139.7020],
      [35.6460, 139.7100], [35.6330, 139.7160], [35.6260, 139.7230],
      [35.6190, 139.7280], [35.6450, 139.7470], [35.6550, 139.7570],
      [35.6840, 139.7740], [35.6910, 139.7700], [35.6990, 139.7650],
      [35.6960, 139.7940], [35.6960, 139.8140], [35.7490, 139.8040],
      [35.7370, 139.6540], [35.7510, 139.7090], [35.6970, 139.8260],
      [35.6540, 139.7960], [35.6270, 139.7760], [35.5620, 139.7160],
      [35.5300, 139.7030],
    ], 200),
    map: {
      rivers: [
        {
          name: 'Sumida River',
          points: [
            [35.7390, 139.7990], [35.7230, 139.7970], [35.7110, 139.7970],
            [35.7000, 139.7990], [35.6880, 139.8010], [35.6760, 139.8000],
            [35.6630, 139.8020], [35.6520, 139.8040], [35.6400, 139.8090],
          ],
        },
        {
          name: 'Arakawa River',
          points: [
            [35.7900, 139.8200], [35.7700, 139.8150], [35.7510, 139.8140],
            [35.7330, 139.8170], [35.7150, 139.8170], [35.6960, 139.8180],
            [35.6780, 139.8200], [35.6610, 139.8190], [35.6450, 139.8170],
          ],
        },
      ],
      bridges: [
        [35.7240, 139.7980], [35.7110, 139.7990], [35.6980, 139.8010],
        [35.6850, 139.8020], [35.6720, 139.8030], [35.6590, 139.8060],
        [35.7500, 139.8150], [35.7330, 139.8180], [35.7160, 139.8190],
        [35.6990, 139.8200], [35.6820, 139.8210], [35.6650, 139.8200],
      ],
    },
    disasters: [{
      id: 'bay-surge',
      cityId: 'tokyo',
      title: 'Tokyo Bay Seismic Surge',
      subtitle: 'Shinagawa–Haneda corridor disruption',
      center: [35.5900, 139.7600],
      radius: 2,
    }],
  },
}
