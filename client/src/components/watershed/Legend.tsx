import type { RiverLayerState } from '../../utils/watershed/riverStreamLayer'
import type { StationLayerState } from '../stations/hydrologyStationLayer'
import Button from '../common/Button'

type AnalysisLayer = {
  enabled: boolean
  message: string
  error: boolean
  onChange: (enabled: boolean) => void
}

type Props = {
  baseMap: 'osm' | 'satellite'
  onBaseMapChange: (baseMap: 'osm' | 'satellite') => void
  baseMapError: boolean
  state: RiverLayerState
  onChange: (enabled: boolean) => void
  onRetry: () => void
  stations: StationLayerState
  onStationsChange: (enabled: boolean) => void
  onStationsRetry: () => void
  analysisLayers: { buildings: AnalysisLayer; wards: AnalysisLayer } | null
  analysisLayersLoading: boolean
}

function AnalysisLayerToggle({ label, swatch, layer }: { label: string; swatch: string; layer: AnalysisLayer }) {
  return (
    <>
      <label className="flex cursor-pointer items-center gap-[7px]">
        <input type="checkbox" checked={layer.enabled} onChange={event => layer.onChange(event.target.checked)} />
        <span className={swatch} />
        {label}
      </label>
      {layer.message && <span role={layer.error ? 'alert' : 'status'} className={`text-[.72rem] ${layer.error ? 'text-[#a33432]' : 'text-[#60777d]'}`}>{layer.message}</span>}
    </>
  )
}

export default function Legend({ baseMap, onBaseMapChange, baseMapError, state, onChange, onRetry, stations, onStationsChange, onStationsRetry, analysisLayers, analysisLayersLoading }: Props) {
  return (
    <div className="absolute top-3 right-3 z-[1000] flex max-w-[230px] flex-col gap-[7px] rounded-[6px] bg-white px-3 py-[10px] text-[.8rem] shadow-[0_1px_5px_#0004] print:hidden" aria-label="Map layers">
      <strong>Map layers</strong>
      <fieldset className="flex flex-col gap-[7px] border-b border-[#dce5e8] pb-3">
        <legend className="mb-2 text-[.72rem] font-semibold text-[#60777d]">Base map</legend>
        <label className="flex cursor-pointer items-center gap-[7px]">
          <input type="radio" name="base-map" checked={baseMap === 'osm'} onChange={() => onBaseMapChange('osm')} />
          OpenStreetMap
        </label>
        <label className="flex cursor-pointer items-center gap-[7px]">
          <input type="radio" name="base-map" checked={baseMap === 'satellite'} onChange={() => onBaseMapChange('satellite')} />
          Satellite
        </label>
        {baseMapError && <span role="alert" className="text-[.72rem] text-[#a33432]">Some base map tiles could not be loaded. Check your connection or switch base maps.</span>}
      </fieldset>
      <label className="flex cursor-pointer items-center gap-[7px]">
        <input type="checkbox" checked={state.enabled} onChange={event => onChange(event.target.checked)} />
        <span className="w-[18px] border-t-[3px] border-solid border-[#1384c4]" />
        River Stream
      </label>
      {state.message && <span role={state.error ? 'alert' : 'status'} className={`text-[.72rem] ${state.error ? 'text-[#a33432]' : 'text-[#60777d]'}`}>{state.message}</span>}
      {state.error && <Button variant="secondary" size="small" onClick={onRetry}>Retry</Button>}
      <label className="flex cursor-pointer items-center gap-[7px]">
        <input type="checkbox" checked={stations.enabled} onChange={event => onStationsChange(event.target.checked)} />
        <span className="h-3 w-3 rounded-full border-2 border-white bg-[#742aa5] shadow-[0_0_0_1px_#742aa5]" />
        Hydrology stations
      </label>
      {stations.message && <span role={stations.error ? 'alert' : 'status'} className={`text-[.72rem] ${stations.error ? 'text-[#a33432]' : 'text-[#60777d]'}`}>{stations.message}</span>}
      {stations.error && <Button variant="secondary" size="small" onClick={onStationsRetry}>Retry stations</Button>}
      {analysisLayersLoading && <span role="status" className="text-[.72rem] text-[#60777d]">Loading building footprints and ward boundaries…</span>}
      {analysisLayers && (
        <>
          <AnalysisLayerToggle label="Building footprints" swatch="h-3 w-3 border border-[#a61e4d] bg-yellow-300" layer={analysisLayers.buildings} />
          <AnalysisLayerToggle label="Ward boundaries" swatch="w-[18px] border-t-2 border-dashed border-[#343a40]" layer={analysisLayers.wards} />
        </>
      )}
      <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener" className="text-[.72rem] underline">
        Report a map issue
      </a>
    </div>
  )
}
