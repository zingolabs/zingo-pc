export type Point = { x: number; y: number };

/** A path of cubic Bézier segments, each [start, control 1, control 2, end]. */
export type Track = { d: string; segments: [Point, Point, Point, Point][] };

const cubic = (s: [Point, Point, Point, Point], t: number): Point => {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const e = t * t * t;
  return {
    x: a * s[0].x + b * s[1].x + c * s[2].x + e * s[3].x,
    y: a * s[0].y + b * s[1].y + c * s[2].y + e * s[3].y,
  };
};

const p = (x: number, y: number): Point => ({ x, y });

/** Through the three mix nodes. */
export const NYM_TRACK: Track = {
  d: "M 60 94 C 108 98, 128 106, 150 74 C 170 44, 204 38, 238 56 C 254 64, 266 64, 276 62",
  segments: [
    [p(60, 94), p(108, 98), p(128, 106), p(150, 74)],
    [p(150, 74), p(170, 44), p(204, 38), p(238, 56)],
    [p(238, 56), p(254, 64), p(266, 64), p(276, 62)],
  ],
};

/** Straight to the server, with Nym off. */
export const DIRECT_TRACK: Track = {
  d: "M 60 94 C 130 88, 206 72, 276 62",
  segments: [[p(60, 94), p(130, 88), p(206, 72), p(276, 62)]],
};

const SAMPLES_PER_SEGMENT = 64;

/** Points along the track with the distance travelled to each: what SVG's getPointAtLength reads. */
export const measure = (track: Track): { points: Point[]; lengths: number[]; total: number } => {
  const points: Point[] = [track.segments[0][0]];
  const lengths: number[] = [0];
  track.segments.forEach((segment) => {
    for (let i = 1; i <= SAMPLES_PER_SEGMENT; i++) {
      const next = cubic(segment, i / SAMPLES_PER_SEGMENT);
      const last = points[points.length - 1];
      lengths.push(lengths[lengths.length - 1] + Math.hypot(next.x - last.x, next.y - last.y));
      points.push(next);
    }
  });
  return { points, lengths, total: lengths[lengths.length - 1] };
};

/** The point a share of the track's length along it, from 0 to 1. */
export const pointAt = (measured: ReturnType<typeof measure>, share: number): Point => {
  const target = Math.min(1, Math.max(0, share)) * measured.total;
  const { points, lengths } = measured;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < target) i++;
  const span = lengths[i] - lengths[i - 1];
  const f = span > 0 ? (target - lengths[i - 1]) / span : 0;
  return {
    x: points[i - 1].x + (points[i].x - points[i - 1].x) * f,
    y: points[i - 1].y + (points[i].y - points[i - 1].y) * f,
  };
};
