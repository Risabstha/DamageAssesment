import { baseMapAttribution } from "../../utils/watershed/baseMap";
import type { BaseMap } from "../../utils/watershed/baseMap";

export default function MapAttribution({ baseMap }: { baseMap: BaseMap }) {
  return baseMap === "osm" ? (
    <>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors</>
  ) : <>{baseMapAttribution.satellite}</>;
}
