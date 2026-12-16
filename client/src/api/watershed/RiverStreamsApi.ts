import api from "../Api";

export type RiverStreams = GeoJSON.FeatureCollection<
  GeoJSON.LineString | GeoJSON.MultiLineString,
  {
    name: string | null;
    waterway: string | null;
  }
>;

export async function getRiverStreams(
  bounds: [number, number, number, number],
  signal: AbortSignal,
) {
  return (
    await api.get<RiverStreams>("/watershed/river-streams", {
      params: { bbox: bounds.join(",") },       //* bbox=80.05,26.35,88.20,30.47
      signal,
    })
  ).data;
}

export type RiverBuffer = GeoJSON.Feature<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  {
    stream_id: number;
    name: string | null;
    waterway: string | null;
    distance_m: number;
    area_km2: number;
  }
>;

export async function getRiverBuffer(
  streamId: number,
  distance: number,
  signal: AbortSignal,              //* lets the client cancel an API request that is no longer needed. It’s passed to Axios as an option—not sent as request data.
) {
  return (
    await api.get<RiverBuffer>(`/watershed/river-streams/${streamId}/buffer`, {
      params: { distance },
      signal,
    })
  ).data;
}

export type CombinedRiverBuffer = GeoJSON.Feature<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  { stream_ids: number[]; distance_m: number; area_km2: number }
>;

export async function getRiverBuffers(
  streamIds: number[],
  distance: number,
  signal: AbortSignal,            //* lets the client cancel an API request that is no longer needed. It’s passed to Axios as an option—not sent as request data.
) {
  return (
    await api.post<CombinedRiverBuffer>(
      "/watershed/river-streams/buffer",
      { stream_ids: streamIds, distance },
      { signal },
    )
  ).data;
}
