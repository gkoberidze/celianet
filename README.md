# CeliaNet

**CeliaNet — Bio-Inspired Autonomous Infrastructure Engine** is an interactive city-network resilience simulator. It explores how a network that adapts to changing flow can respond to failures, and compares that design with a traditional Minimum Spanning Tree (MST).

## What it does

- Displays illustrative power/telecom network nodes over dark map tiles for Tbilisi and Tokyo.
- Simulates flow through a graph and updates connection conductivity over time, strengthening busy routes and allowing weaker redundant routes to fade.
- Lets you trigger preset or local disasters and cut individual cables to see the network respond.
- Compares the adaptive network with an MST baseline and runs a 100-trial benchmark. Each trial randomly removes 15% of active links and measures how many live node pairs remain connected.
- Exports the current network as GeoJSON.

> **Important:** This is a prototype simulation. The substations, links, disaster scenarios, and coordinates are illustrative and are not verified locations or representations of real city utility infrastructure. Results are educational, not engineering or emergency-planning advice.

## Run locally

### Requirements

- Node.js 20.19+ or 22.12+
- npm
- Internet access for the map tiles

### Install and start

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`).

### Other commands

```bash
npm run build  # Type-check and create a production build in dist/
npm run preview # Serve the production build locally
npm run lint   # Run Oxlint
```

## Using the simulator

1. Choose **Tbilisi** or **Tokyo** and select **CeliaNet Bio-Solver** or **Traditional Engineering — MST**.
2. Select a disaster preset, or activate the earthquake tool and click the map. Use the cable-cut tool to sever a nearby connection.
3. Watch active routes and the live resilience metrics, then reset or run the 100-disaster benchmark to compare designs.
4. Use the map controls to zoom, switch between dark and satellite imagery, or unlock map navigation.

The simulation runs in the browser; it has no application backend or API keys. Map tiles are provided by Esri and require an internet connection.

## Tech stack

- React, TypeScript, Vite
- Tailwind CSS v4
- Leaflet for maps
- HTML Canvas for network rendering and flow particles
