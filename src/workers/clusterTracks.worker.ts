import type { Coordinate } from '../core/routeFallback';

interface Track {
  start: Coordinate;
  end: Coordinate;
  start_date_local: string;
  distance: number;
}

self.onmessage = ({ data }: MessageEvent<Track[]>) => {
  // Keep original indices so the page can resolve each representative activity.
  const tracks = data
    .map((track, index) => ({ ...track, index }))
    .sort(
      (a, b) =>
        new Date(b.start_date_local).getTime() -
        new Date(a.start_date_local).getTime()
    );
  const clusters: { index: number; count: number }[] = [];
  const used = new Set<number>();
  for (let i = 0; i < tracks.length; i++) {
    if (used.has(i)) continue;
    const current = tracks[i];
    const distanceBucket = Math.round(current.distance / 2000);
    let count = 1;
    for (let j = i + 1; j < tracks.length; j++) {
      if (used.has(j)) continue;
      const candidate = tracks[j];
      if (Math.round(candidate.distance / 2000) !== distanceBucket) continue;
      const startClose =
        Math.abs(current.start[0] - candidate.start[0]) < 0.005 &&
        Math.abs(current.start[1] - candidate.start[1]) < 0.005;
      const endClose =
        Math.abs(current.end[0] - candidate.end[0]) < 0.005 &&
        Math.abs(current.end[1] - candidate.end[1]) < 0.005;
      if (startClose && endClose) {
        used.add(j);
        count++;
      }
    }
    used.add(i);
    clusters.push({ index: tracks[i].index, count });
  }
  self.postMessage(clusters);
};
