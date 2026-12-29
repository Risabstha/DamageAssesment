import api from "../Api";

export type HydrologyStation = {
  id: number;
  station_name: string;
  river_name: string | null;
  latitude: number;
  longitude: number;
  elevation: number | null;
  point_value: number | null;
  point_observed_at: string | null;
  district: string | null;
  description: string | null;
  fetched_at: string;
};

export type HydrologyStationsResponse = {
  stations: HydrologyStation[];
  failed_station_ids: number[];
  expected_station_count: number;
};

export type AdminStation = {
  station_id: number;
  station_name: string;
  river_name: string | null;
  latitude: number | null;
  longitude: number | null;
  river_bed_elevation: number | null;
  district: string | null;
  description: string | null;
  is_active: boolean;
  metadata_updated_at: string | null;
  created_at: string;
};

export type AdminStationPage = {
  stations: AdminStation[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type StationMetadataUpdate = {
  station_name?: string;
  river_name?: string | null;
  latitude?: number;
  longitude?: number;
  elevation?: number;
  district?: string | null;
  description?: string | null;
};

export async function listAdminStations(page: number, limit: number, signal: AbortSignal) {
  return (await api.get<AdminStationPage>(`/stations/${page}/${limit}`, { signal })).data;
}

export type StationStatusFilter = "all" | "active" | "inactive";

export async function listAdminStationsByStatus(
  status: Exclude<StationStatusFilter, "all">,
  page: number,
  limit: number,
  signal: AbortSignal,
) {
  return (await api.get<AdminStationPage>(`/stations/status/${status}/${page}/${limit}`, { signal })).data;
}

export async function searchAdminStations(page: number, limit: number, query: string, signal: AbortSignal) {
  return (await api.get<AdminStationPage>(`/stations/search/${page}/${limit}`, {
    params: { q: query },
    signal,
  })).data;
}

export async function createStation(input: StationMetadataUpdate & {
  station_id: number;
  station_name: string;
  latitude: number;
  longitude: number;
}) {
  await api.post("/stations", input);
}

export async function updateStation(stationId: number, input: StationMetadataUpdate) {
  await api.patch(`/stations/${stationId}`, input);
}

export async function setStationStatus(stationId: number, isActive: boolean) {
  await api.patch(`/stations/${stationId}/status`, { is_active: isActive });
}

export async function deleteStation(stationId: number) {
  await api.delete(`/stations/${stationId}`);
}

export async function deleteStations(ids: number[]) {
  return (await api.delete<{ success: boolean; deleted: number }>("/stations/many", { data: { ids } })).data;
}

export async function getHydrologyStations(signal: AbortSignal) {
  return (
    //! no need to add catch blocks for common error handling due to the interceptor
    await api.get<HydrologyStationsResponse>("/station/hydrology-stations", {
      signal,
    })
  ).data;
}


//? SSE (Server-Sent Events) for real-time hydrology station updates
function isStationsResponse(value: unknown): value is HydrologyStationsResponse {
  if (!value || typeof value !== "object" ||
    !("stations" in value) || !Array.isArray(value.stations) ||
    !("failed_station_ids" in value) || !Array.isArray(value.failed_station_ids) ||
    !value.failed_station_ids.every((id: unknown) => typeof id === "number") ||
    !("expected_station_count" in value) || typeof value.expected_station_count !== "number") return false;

  return value.stations.every((station: unknown) => {
    if (!station || typeof station !== "object") return false;
    const fields: Record<string, unknown> = Object.fromEntries(Object.entries(station));
    return ["id", "latitude", "longitude"].every(key =>
      typeof fields[key] === "number" && Number.isFinite(fields[key])) &&
      ["station_name", "fetched_at"].every(key => typeof fields[key] === "string") &&
      ["river_name", "point_observed_at", "district", "description"].every(key =>
        fields[key] === null || typeof fields[key] === "string") &&
      ["elevation", "point_value"].every(key =>
        fields[key] === null || (typeof fields[key] === "number" && Number.isFinite(fields[key])));
  });
}
export function subscribeHydrologyStations(
  onData: (data: HydrologyStationsResponse) => void,
  onError: (message: string) => void,
) {
  const source = new EventSource(
    api.getUri({ url: "/station/hydrology-stations/stream" }),
    { withCredentials: true },
  );
  source.addEventListener("stations", (event: MessageEvent<string>) => {
    let data: unknown;
    try {
      data = JSON.parse(event.data);
    } catch {
      onError("Invalid hydrology station data received.");
      return;
    }
    if (!isStationsResponse(data)) {
      onError("Invalid hydrology station data received.");
      return;
    }
    onData(data);
  });
  source.addEventListener("station-error", () => {
    onError("Could not save hydrology station data.");
  });
  source.onerror = () => {
    onError("Hydrology station connection lost. Reconnecting…");
  };
  return () => source.close();
}
