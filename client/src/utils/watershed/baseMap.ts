import L from "leaflet";

export type BaseMap = "osm" | "satellite";

export const baseMapAttribution: Record<BaseMap, string> = {
  osm: "© OpenStreetMap contributors",
  satellite: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
};

export function createBaseMap(baseMap: BaseMap) {
  return baseMap === "satellite"
    ? L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        {
          maxZoom: 19,
          attribution: baseMapAttribution.satellite,
        },
      )
    : L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: baseMapAttribution.osm,
      });
}
