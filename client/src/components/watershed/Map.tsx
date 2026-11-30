import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import type {} from "leaflet-draw";
// Use the patched source: Leaflet Draw 1.0.4 has an undeclared variable in area formatting.
import "leaflet-draw/dist/leaflet.draw-src.js";
import "leaflet/dist/leaflet.css";
import "leaflet-draw/dist/leaflet.draw.css";
import type { Geometry, Results } from "../../types/watershed";
import { extractGeometry } from "../../utils/geometry";
import { createBaseMap } from "../../utils/watershed/baseMap";
import type { BaseMap } from "../../utils/watershed/baseMap";
import Legend from "./Legend";
import RiverStreamPanel from "../river_stream/RiverStreamPanel";
import HydrologyStationDetails from "../stations/HydrologyStationDetails";
import { useRiverBuffer } from "../../hooks/useRiverBuffer";
import { createRiverStreamLayer } from "../../utils/watershed/riverStreamLayer";
import type {
  RiverFeature,
  RiverLayerState,
} from "../../utils/watershed/riverStreamLayer";
import {
  createHydrologyStationLayer,
  type StationLayerState,
  type StationDetailsTarget,
} from "../stations/hydrologyStationLayer";

export type MapHandle = {
  showGeometry: (geometry: Geometry) => void;
  clearGeometry: () => void;
};

type Props = {
  onDraw: (geometry: Geometry) => void;
  overlay: Results["lulc_overlay"];
  baseMap: BaseMap;
  onBaseMapChange: (baseMap: BaseMap) => void;
};

//? defines a React component that can receive a ref from its parent
const Map = forwardRef<MapHandle, Props>(function Map(
  { onDraw, overlay, baseMap, onBaseMapChange },
  ref,
) {
  const mapElement = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.FeatureGroup | null>(null);
  const riverLayerRef = useRef<ReturnType<
    typeof createRiverStreamLayer
  > | null>(null);
  const stationLayerRef = useRef<ReturnType<
    typeof createHydrologyStationLayer
  > | null>(null);
  const [baseMapError, setBaseMapError] = useState(false);
  const [riverState, setRiverState] = useState<RiverLayerState>({
    enabled: false,
    message: "",
    error: false,
  });
  const [stationState, setStationState] = useState<StationLayerState>({
    enabled: true,
    message: "Loading hydrology stations…",
    error: false,
  });
  const [stationDetails, setStationDetails] = useState<StationDetailsTarget[]>(
    [],
  );
  const [selectedStream, setSelectedStream] = useState<RiverFeature | null>(
    null,
  );
  const [bufferDistance, setBufferDistance] = useState<number | null>(null);
  const selectStream = useCallback((stream: RiverFeature | null) => {
    setSelectedStream(stream);
    setBufferDistance(null);
  }, []);
  const riverBuffer = useRiverBuffer(
    selectedStream ? Number(selectedStream.id) : null,
    bufferDistance,
  );

  const showBoundary = useCallback((geometry: Geometry) => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.clearLayers();
    const layer = L.geoJSON(geometry).addTo(layers);
    if (layer.getBounds().isValid())
      mapRef.current?.fitBounds(layer.getBounds(), { padding: [30, 30] });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      showGeometry: showBoundary,
      clearGeometry() {
        layersRef.current?.clearLayers();
      },
    }),
    [showBoundary],
  );

  //? useRef: preserve mutable values across renders without causing re-renders. React doesn't create a new ref object on every render. It returns the same object.
  useEffect(() => {
    //! create the map
    if (!mapElement.current) return; //* HTML element used as the map container. (.current useRef object)
    const map = L.map(mapElement.current).setView([28.2, 84.1], 8); //* L.map(...) creates the Leaflet map. setView sets its initial center and zoom.
    mapRef.current = map; //* keeps the map available to other functions without causing a React re-render.

    //! Create pane and drawing controls
    //! A pane is a container that controls how layers are stacked; a layer is the actual map content.
    //! style.zIndex : A pane with a higher zIndex appears above one with a lower value
    map.createPane("land-cover").style.zIndex = "390"; //* create a pane for land cover land use layer with specified z-index
    map.createPane("river-buffer").style.zIndex = "410"; //* create a pane for river buffer layer with specified z-index

    //! Boundary layer group
    //! A FeatureGroup holds the boundary layer and adds it to the map. The ref lets other functions access it later.
    const layers = new L.FeatureGroup().addTo(map); //* create a feature group for drawn layers and add it to the map
    layersRef.current = layers; //* store the layers in a ref for later use
    map.addControl(
      //! Drawing controls for the boundary layer and Leaflet includes zoom-in (+) and zoom-out (−) controls by default when you create a map using L.map()
      new L.Control.Draw({
        edit: { featureGroup: layers, edit: false, remove: false },
        draw: {
          polygon: {},
          polyline: false,
          rectangle: {},
          circle: false,
          marker: false,
          circlemarker: false,
        },
      }),
    );

    /*
    ! When a polygon is drawn,
     * Leaflet creates a polygon layer, then this handler:
        1. Removes the previous boundary from the group.
        2. Adds the new polygon layer.
        3. Converts it to GeoJSON, extracts its geometry, and passes it to onDraw.
    */
    map.on(L.Draw.Event.CREATED, (event: L.LeafletEvent) => {
      const layer = (event as L.DrawEvents.Created).layer;
      layers.clearLayers();
      layers.addLayer(layer);
      onDraw(extractGeometry((layer as L.Polygon).toGeoJSON()));
    });

    //!   preparing the page for the browser’s print dialog
    const printMedia = window.matchMedia("print");
    let screenView: { center: L.LatLng; zoom: number } | null = null; //* screenView : temporarily stores the map’s screen position and zoom.
    let restoringPrint = false; //* restoringPrint : marks the period when the screen view is being restored.

    /* 
      ! River Stream layer setup 
      * map: the Leaflet map where rivers will appear.
      * () => printMedia.matches || restoringPrint: tells the river layer whether printing or restoring is in progress, so it can temporarily avoid updates.
      * setRiverState: updates the UI with the river layer’s status.
      * selectStream: handles selecting a river.
      * riverLayerRef.current: keeps the layer controller available for later use, such as enabling or disabling rivers.
    */
    const riverLayer = createRiverStreamLayer(
      map,
      () => printMedia.matches || restoringPrint,
      setRiverState,
      selectStream,
    );
    riverLayerRef.current = riverLayer;

    /*
      ! Hydrology Station layer setup - gst station mark on map
      * map: the Leaflet map where stations will appear.
      * setStationState: updates the UI with the station layer’s status.
      * setStationDetails: handles updating the details of each station.
      * stationLayerRef.current: keeps the layer controller available for later use, such as enabling or disabling stations.
     */
    const stationLayer = createHydrologyStationLayer(
      map,
      setStationState,
      setStationDetails,
    );
    stationLayerRef.current = stationLayer;

    //! handles Resize of map
    const resizeMap = () => {
      if (printMedia.matches && !screenView)
        screenView = { center: map.getCenter(), zoom: map.getZoom() };
      map.invalidateSize({ animate: false });
      if (printMedia.matches) {
        const bounds = layers.getBounds();
        if (bounds.isValid())
          map.fitBounds(bounds, { padding: [30, 30], animate: false });
      }
    };
    const onPrintChange = (event: MediaQueryListEvent) => {
      if (!event.matches) restoringPrint = true;
      resizeMap();
      if (!event.matches && screenView) {
        map.setView(screenView.center, screenView.zoom, { animate: false });
        screenView = null;
      }
      if (!event.matches) {
        restoringPrint = false;
        riverLayer.retry();
      }
    };

    //! Handle resizing and printing
    const resizeObserver = new ResizeObserver(resizeMap);
    resizeObserver.observe(mapElement.current);
    printMedia.addEventListener("change", onPrintChange);

    //! Clean up on component unmount
    return () => {
      printMedia.removeEventListener("change", onPrintChange);
      resizeObserver.disconnect();
      riverLayer.dispose();
      riverLayerRef.current = null;
      stationLayer.dispose();
      stationLayerRef.current = null;
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
    };
  }, [onDraw, selectStream]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const tiles = createBaseMap(baseMap);
    tiles.on("loading", () => setBaseMapError(false));
    tiles.on("tileerror", () => setBaseMapError(true));
    tiles.addTo(map);
    return () => {
      tiles.remove();
      tiles.off();
    };
  }, [baseMap, onDraw]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !overlay || "error" in overlay) return;
    const layer = L.imageOverlay(overlay.image, overlay.bounds, {
      pane: "land-cover",
    }).addTo(map);
    return () => {
      layer.remove();
    };
  }, [overlay]);

  const bufferPreview = riverBuffer.preview;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !bufferPreview) return;
    const layer = L.geoJSON(bufferPreview, {
      pane: "river-buffer",
      interactive: false,
      style: {
        color: "#e8590c",
        weight: 2,
        dashArray: "6 4",
        fillColor: "#f59f00",
        fillOpacity: 0.2,
      },
    }).addTo(map);
    return () => {
      layer.remove();
    };
  }, [bufferPreview]);

  function applyBufferAsBoundary() {
    const buffer = riverBuffer.buffer;
    if (!buffer) return;
    showBoundary(buffer.geometry);
    onDraw(buffer.geometry);
    riverLayerRef.current?.clearSelection();
  }

  return (
    <div className="relative min-h-0 min-w-0 flex-1 [@media_screen_and_(max-width:700px)]:h-[45vh] [@media_screen_and_(max-width:700px)]:flex-none print:h-auto print:w-full print:break-inside-avoid print:[&_.leaflet-control-container]:hidden print:[&_.leaflet-river-streams-pane]:hidden print:[&_.leaflet-river-buffer-pane]:hidden print:[&_.leaflet-hydrology-stations-pane]:hidden print:[&_.hydrology-station-tooltip]:hidden print:[&_.hydrology-station-popup]:hidden">
      {/* <h2 className="mb-3 hidden text-[.85rem] font-bold tracking-[.07em] uppercase print:block">
          Land-cover detail
        </h2> */}
      <main
        className="h-full w-full print:h-[400px]"
        ref={mapElement}
        aria-label="Damage Assessment boundary map"
      />
      {stationDetails.map(({ station, stale, tooltip, popup }) => (
        <HydrologyStationPortals
          key={station.id}
          station={station}
          stale={stale}
          tooltip={tooltip}
          popup={popup}
        />
      ))}
      <Legend
        baseMap={baseMap}
        onBaseMapChange={onBaseMapChange}
        baseMapError={baseMapError}
        state={riverState}
        onChange={(enabled) => riverLayerRef.current?.setEnabled(enabled)}
        onRetry={() => riverLayerRef.current?.retry()}
        stations={stationState}
        onStationsChange={(enabled) =>
          stationLayerRef.current?.setEnabled(enabled)
        }
        onStationsRetry={() => stationLayerRef.current?.retry()}
      />
      {selectedStream && (
        <RiverStreamPanel
          key={selectedStream.id}
          stream={selectedStream}
          distance={bufferDistance ?? 10}
          buffer={riverBuffer.buffer}
          loading={riverBuffer.loading}
          error={riverBuffer.error}
          onDistanceChange={setBufferDistance}
          onUseBoundary={applyBufferAsBoundary}
          onRetry={riverBuffer.retry}
          onClose={() => riverLayerRef.current?.clearSelection()}
        />
      )}
    </div>
  );
});

export default Map;

function HydrologyStationPortals({
  station,
  stale,
  tooltip,
  popup,
}: StationDetailsTarget) {
  return (
    <>
      //? This renders station details inside two Leaflet containers: one for
      hover one for click //? One for the tooltip and one for the popup. //?
      createPortal is used to render the details into the specified DOM nodes.
      {createPortal(
        <HydrologyStationDetails station={station} stale={stale} />,
        tooltip,
      )}
      {createPortal(
        <HydrologyStationDetails station={station} stale={stale} />,
        popup,
      )}
    </>
  );
}
