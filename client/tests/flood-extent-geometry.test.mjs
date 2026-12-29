import { test } from "node:test";
import assert from "node:assert/strict";
import { combineFloodExtent } from "../src/utils/geometry.ts";
import { floodGeoJsonToKml } from "../src/utils/watershed/boundaryDownload.ts";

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

test("converts every flood feature, polygon hole, and property to KML", () => {
  const first = square(0);
  first.push([[0.2, 0.2], [0.2, 0.8], [0.8, 0.8], [0.2, 0.2]]);
  const kml = floodGeoJsonToKml({
    type: "FeatureCollection",
    features: [
      { ...feature({ type: "Polygon", coordinates: first }), properties: { flood: 1, area_ha: 2.5 } },
      feature({ type: "MultiPolygon", coordinates: [square(2), square(4)] }),
    ],
  }, "Flood & report");
  assert.equal((kml.match(/<Placemark>/g) ?? []).length, 2);
  assert.equal((kml.match(/<Polygon>/g) ?? []).length, 3);
  assert.equal((kml.match(/<innerBoundaryIs>/g) ?? []).length, 1);
  assert.match(kml, /<name>Flood &amp; report<\/name>/);
  assert.match(kml, /<Data name="area_ha"><value>2\.5<\/value><\/Data>/);
});

test("exports empty flood results and rejects malformed geometry", () => {
  const kml = floodGeoJsonToKml({ type: "FeatureCollection", features: [] }, "Empty");
  assert.match(kml, /<Document><\/Document>/);
  assert.throws(() => floodGeoJsonToKml({ type: "FeatureCollection", features: [
    feature({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [2, 2]]] }),
  ] }, "Invalid"), /invalid polygon feature/i);
  assert.throws(() => floodGeoJsonToKml({ type: "FeatureCollection", features: [
    feature({ type: "Point", coordinates: [0, 0] }),
  ] }, "Invalid"), /invalid polygon feature/i);
});
