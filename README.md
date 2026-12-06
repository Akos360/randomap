# RandoMap

**Type a seed, get an island.** RandoMap grows a whole island from a word: coastline, mountains, rivers, lakes, climate, towns, roads and names. It draws the result as a hand-drawn parchment map and as a 3D scene you can fly around.

**Live: [randomap-app.web.app](https://randomap-app.web.app)**

![The parchment map of Sorra, from the seed "misty-harbour"](docs/map.jpg)

![The same island in 3D](docs/3d.jpg)

## What it does

- **Same seed, same island.** The seed and four settings live in the URL, so a link always rebuilds exactly the same island.
- **Hand-drawn 2D map with level of detail.** Zooming in brings out contour lines, streams, hills, dense forest and grass, reed and dune marks. Ink coastlines with ripple lines, painted biomes, mountain and tree symbols, curved river names, a compass, a scale bar and a title. You can pan and zoom it, and download it as a 2400 px PNG.
- **3D view with level of detail.** Terrain chunks switch between four resolutions by distance, with fine ridged relief, thousands of instanced trees and house clusters for towns. The terrain uses the map's own colours, with see-through animated water, town markers and a fly-around camera.
- **Settings.** Sea level, ruggedness, rivers and number of towns, with live updates.
- **Island of the day and a gallery.** Everyone gets the same island each day. Visitors can save islands and like them.
- **Works on phones.** The controls become a bottom sheet, and you can pinch to zoom.

| Settings | Phone |
| --- | --- |
| ![Settings panel](docs/settings.jpg) | ![Phone layout](docs/phone.jpg) |

## How an island is made

Each step takes its own random stream from the seed, so changing one setting only changes the steps that depend on it.

1. **Points and cells.** About 16,000 Poisson-disc points become a Voronoi mesh, stored in flat typed arrays.
2. **Land.** Domain-warped fractal simplex noise, pulled down toward the map edge. Heights are re-ranked so most land is low and only a few peaks are high.
3. **Water.** The ocean is flood-filled in from the border. A priority flood fills dips so all water can drain. Water flow builds up downhill into rivers, and dips above a minimum size become lakes.
4. **Climate.** Moisture comes from distance to water, minus a rain shadow behind the mountains (taken along the wind). A Whittaker-style table turns temperature and moisture into biomes.
5. **Towns and roads.** Sites are scored for water, flat ground and coast, then picked greedily with spacing between them. Roads are a minimum spanning tree, and each link is routed with A\* over the cells, reusing roads already built.
6. **Names.** An order-2 Markov chain trained on a hand-made word list.

Generation runs in a Web Worker (Comlink, with the typed arrays handed over rather than copied) together with the detailed relief and the whole map model, about 1–1.5 s on a laptop. While a slider moves, only the newest request is kept, so the page never freezes.

## Stack

React 19 · TypeScript · Vite · Canvas 2D · three.js with @react-three/fiber · d3-delaunay · simplex-noise · Comlink · Firebase Hosting, anonymous Auth and Firestore (lite SDK, loaded only for the gallery) · Vitest · GitHub Actions for automatic deploys

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # generator, geometry, label and URL tests
npm run build
```

`npm run deploy:rules` deploys the Firestore rules and the auth settings. `npm run check:rules` tests the rules against the live project.
