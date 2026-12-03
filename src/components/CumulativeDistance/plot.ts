import type { distanceSeries } from './series';

export type Series = NonNullable<ReturnType<typeof distanceSeries>>;

export const plotPosition = (time: number, { start, end }: Series) =>
  (time - start) / (end - start);

export const drawDistance = (
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  series: Series
) => {
  const context = canvas.getContext('2d');
  if (!context || !width || !height) return;

  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  context.scale(canvas.width / width, canvas.height / height);

  const colors = getComputedStyle(canvas);
  const color = (name: string) =>
    colors.getPropertyValue(`--distance-${name}`).trim();
  const x = (time: number) => plotPosition(time, series) * width;
  const y = (km: number) => height * (1 - km / series.ticks[0]);

  const path = new Path2D();
  path.moveTo(0, height);
  let previousY = height;
  for (const point of series.days) {
    const nextX = x(point.time);
    const nextY = y(point.km);
    path.lineTo(nextX, previousY);
    path.lineTo(nextX, nextY);
    previousY = nextY;
  }

  const area = new Path2D(path);
  area.lineTo(x(series.latest.time), height);
  area.closePath();
  const gradient = context.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, color('fill'));
  gradient.addColorStop(1, color('fill-end'));
  context.fillStyle = gradient;
  context.fill(area);

  context.strokeStyle = color('line');
  context.lineWidth = 2;
  context.lineJoin = 'round';
  context.stroke(path);
};
