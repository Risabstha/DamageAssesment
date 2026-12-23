import { test } from "node:test";
import assert from "node:assert/strict";
import { combineFloodExtent } from "../src/utils/geometry.ts";

const square = (x) => [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]];
const feature = (geometry) => ({ type: "Feature", properties: {}, geometry });

test("combines every polygon and multipolygon part into one boundary", () => {
  const first = square(0);
  const second = square(2);
  const third = square(4);
  assert.deepEqual(combineFloodExtent({
    type: "FeatureCollection",
    features: [
      feature({ type: "Polygon", coordinates: first }),
      feature({ type: "MultiPolygon", coordinates: [second, third] }),
    ],
  }), { type: "MultiPolygon", coordinates: [first, second, third] });
});

test("rejects empty or non-polygon flood results", () => {
  assert.throws(() => combineFloodExtent({ type: "FeatureCollection", features: [] }), /no polygon features/i);
  assert.throws(() => combineFloodExtent({
    type: "FeatureCollection",
    features: [feature({ type: "Point", coordinates: [0, 0] })],
  }), /Polygon or MultiPolygon/);
  assert.throws(() => combineFloodExtent({
    type: "FeatureCollection",
    features: [{ type: "FeatureCollection", features: [] }],
  }), /invalid feature/i);
  assert.throws(() => combineFloodExtent({
    type: "FeatureCollection",
    features: [feature({ type: "FeatureCollection", features: [feature({ type: "Polygon", coordinates: square(0) })] })],
  }), /Polygon or MultiPolygon/);
});
