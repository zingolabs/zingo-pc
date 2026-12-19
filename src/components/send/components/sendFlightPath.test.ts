import { DIRECT_TRACK, NYM_TRACK, measure, pointAt } from "./sendFlightPath";

describe("sendFlightPath", () => {
  it("Tests that a track starts at the seal and ends at the destination", () => {
    [NYM_TRACK, DIRECT_TRACK].forEach((track) => {
      const m = measure(track);
      expect(pointAt(m, 0)).toEqual({ x: 60, y: 94 });
      const end = pointAt(m, 1);
      expect(end.x).toBeCloseTo(276);
      expect(end.y).toBeCloseTo(62);
    });
  });

  it("Tests that shares out of range are held at the ends and the Nym track is the longer", () => {
    const m = measure(NYM_TRACK);
    expect(pointAt(m, -1)).toEqual(pointAt(m, 0));
    expect(pointAt(m, 2)).toEqual(pointAt(m, 1));
    expect(m.total).toBeGreaterThan(measure(DIRECT_TRACK).total);
  });
});
