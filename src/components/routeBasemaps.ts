import gcoord from 'gcoord';
import type { StyleSpecification } from 'maplibre-gl';
import type { Coordinate } from '../core/routeFallback';

export type MapProvider = 'mapbox' | 'carto' | 'amap' | 'satellite';

// Keep the stored GPS tracks and the saved camera in WGS84. Only AMap
// requires a GCJ-02 offset, applied to both the map center and route points.
export function toAMap(point: Coordinate): Coordinate {
  return gcoord.transform(point, gcoord.WGS84, gcoord.GCJ02);
}

export function fromAMap(point: Coordinate): Coordinate {
  return gcoord.transform(point, gcoord.GCJ02, gcoord.WGS84);
}

const rasterMaps = {
  amap: {
    // style=8 matches AMap JS API 2.0's current desktop basemap; style=7 is legacy.
    tiles: [1, 2, 3, 4].map(
      (n) =>
        `https://webrd0${n}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}`
    ),
    attribution:
      '© <a href="https://www.amap.com/" target="_blank" rel="noopener">高德地图</a>',
  },
  satellite: {
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution:
      'Esri, Vantor, Earthstar Geographics, and the GIS User Community',
  },
};

export function basemapStyle(
  provider: MapProvider,
  dark: boolean
): string | StyleSpecification {
  if (provider === 'mapbox')
    return `mapbox://styles/mapbox/${dark ? 'dark' : 'light'}-v11`;
  if (provider === 'carto')
    return `https://basemaps.cartocdn.com/gl/${dark ? 'dark-matter' : 'positron'}-gl-style/style.json`;

  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tileSize: 256,
        maxzoom: 18,
        ...rasterMaps[provider],
      },
    },
    layers: [{ id: 'basemap', type: 'raster', source: 'basemap' }],
  };
}
