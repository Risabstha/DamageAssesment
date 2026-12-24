import { useEffect, useState, type RefObject, type SubmitEvent } from "react";
import { Download, Loader2, Map, ZoomIn } from "lucide-react";
import { errorMessage } from "../../api/Api";
import * as floodApi from "../../api/FloodExtent/FloodExtent";
import type { FloodReport, FloodResult } from "../../api/FloodExtent/FloodExtent";
import Button from "../common/Button";
import PreviewModal from "../modal/PreviewModal";
import { AnalysisParameters } from "./FloodExtentAnalysis";

const sectionHeadingClass = "flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]";

export type FloodSelectedReport = {
  id: string;
  index: string;
  inputs?: FloodReport["inputs"];
  created_at?: string;
  updated_at?: string;
};

function Preview({ path }: { path: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    floodApi
      .getResultFile(path)
      .then((blob) => {
        if (active) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch((reason: unknown) => {
        if (active) setError(errorMessage(reason, "Could not load preview."));
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  if (error)
    return (
      <p
        role="alert"
        className="rounded-md border-l-4 border-[#a33432] bg-[#fff1ef] px-3 py-2.5 text-sm leading-5 text-[#a33432]"
      >
        Preview: {error}
      </p>
    );
  if (!url)
    return (
      <p
        role="status"
        className="flex items-center gap-2 text-xs text-[#71858b]"
      >
        <Loader2 size={14} aria-hidden="true" className="animate-spin" />
        Loading preview…
      </p>
    );
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open flood extent preview"
        className="w-full cursor-zoom-in rounded-md text-left focus-visible:outline-2 focus-visible:outline-[#12776f]"
      >
        <img
          src={url}
          alt="Flood extent analysis preview"
          className="max-h-64 w-full rounded-md object-contain ring-1 ring-[#dce5e8] ring-offset-2 ring-offset-white"
        />
        <span className="mt-1.5 flex items-center gap-1 text-xs text-[#60777b]">
          <ZoomIn size={13} aria-hidden="true" className="text-[#12776f]" />
          Click to enlarge
        </span>
      </button>
      {open && <PreviewModal src={url} onClose={() => setOpen(false)} />}
    </>
  );
}


type Props = {
  visible: boolean;
  selected: FloodSelectedReport;
  result: FloodResult | null;
  busy: boolean;
  watershedBusy: boolean;
  recalculating: boolean;
  recalculateError: string;
  boundaryMessage: string;
  boundaryError: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onClear: () => void;
  onAddBoundary: () => void;
  onRecalculate: (event: SubmitEvent<HTMLFormElement>) => void;
  onDownload: (path: string, filename: string) => void;
};

export default function FloodExtentResult({ visible, selected, result, busy, watershedBusy, recalculating, recalculateError, boundaryMessage, boundaryError, headingRef, onClear, onAddBoundary, onRecalculate, onDownload }: Props) {
  return (
      <section
          id="flood-results-section"
          hidden={!visible}
          aria-labelledby="flood-result-heading"
          className="space-y-5 mt-6"
        >
          <div className="flex items-center justify-between gap-3 ">
            <h3
              ref={headingRef}
              id="flood-result-heading"
              tabIndex={-1}
              className={`${sectionHeadingClass}`}
            >
              <Map size={14} aria-hidden="true" className="text-[#12776f]" />
              Current result
            </h3>
            <Button
              variant="secondary"
              size="small"
              disabled={busy}
              onClick={onClear}
            >
              Clear
            </Button>
          </div>
          <div className="space-y-1.5 rounded-lg bg-[#f2f7f7] px-3 py-2.5 text-xs leading-5 text-[#60777b]">
            <p>
              Index :{" "}
              <span className="font-semibold text-[#183c40]">
                {selected.index}
              </span>
            </p>
            {/* {selected.created_at && (
              <>
                <p>Created : {selected.created_at}</p>
                <p>
                  {selected.updated_at &&
                    `Updated : ${selected.updated_at}`}
                </p>
              </>
            )} */}
            {selected.inputs && (
              <>
                <p>
                  Input :{" "}
                  {selected.inputs.mode === "stack"
                    ? "Multiband TIFF"
                    : "Separate bands"}{" "}
                </p>
                <p>
                  AOI : {selected.inputs.hasAoi ? "Included" : "Not included"}
                </p>
              </>
            )}
          </div>
          {!result && (
            <p
              role="alert"
              className="rounded-md border-l-4 border-[#79500d] bg-[#fff4df] px-3 py-2.5 text-sm leading-5 text-[#79500d]"
            >
              This saved report has incomplete or unsupported result data. Its
              name can still be changed or the report deleted.
            </p>
          )}
          {result && (
            <>
             
              <dl className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-[#dce5e8] bg-[#f2f7f7] px-3 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#60777b]">
                    Index
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#183c40]">
                    {result.index}
                  </dd>
                </div>
                <div className="rounded-lg border border-[#dce5e8] bg-[#f2f7f7] px-3 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#60777b]">
                    {/* Polygons */}
                    Min pixels
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#183c40]">
                    {/* {result.polygons} */}
                    {result.minPixels} px
                  </dd>
                </div>
                <div className="rounded-lg border border-[#dce5e8] bg-[#f2f7f7] px-3 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#60777b]">
                    Flooded area
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#183c40]">
                    {result.areaHa === null
                      ? "Unavailable"
                      : `${result.areaHa} ha`}
                  </dd>
                </div>
                <div className="rounded-lg border border-[#dce5e8] bg-[#f2f7f7] px-3 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#60777b]">
                    Threshold
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#183c40]">
                    {result.threshold}
                  </dd>
                </div>
              </dl>

               <Preview
                key={`preview-${result.files.preview}`}
                path={result.files.preview}
              />
              <div className="space-y-2">
                <div className="grid">
                  <Button
                    variant="primary"
                    disabled={busy || watershedBusy}
                    onClick={() => {
                      onAddBoundary();
                    }}
                  >
                    Use as watershed boundary
                  </Button>
                </div>
                {/* <p className="text-xs leading-5 text-[#60777b]">
                  Adds all flood polygons as one boundary. Multiple boundaries
                  are analyzed where they overlap.
                </p> */}
                {boundaryMessage && (
                  <p
                    role={boundaryError ? "alert" : "status"}
                    className={`rounded-md border-l-4 px-3 py-2 text-xs leading-5 ${
                      boundaryError
                        ? "border-[#a33432] bg-[#fff1ef] text-[#a33432]"
                        : "border-[#12776f] bg-[#edf8f3] text-[#185e5a]"
                    }`}
                  >
                    {boundaryMessage}
                  </p>
                )}
              </div>
              {selected.inputs === null ? (
                <p className="text-xs leading-5 text-[#60777b]">
                  Original inputs are unavailable; this report cannot be
                  recalculated.
                </p>
              ) : (
                <form
                  key={`recalculate-${result.files.preview}`}
                  onSubmit={(event) => void onRecalculate(event)}
                  className="space-y-3 border-t border-[#e3ecee] pt-4"
                >
                  <span className="text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]">
                    Recalculate parameters
                  </span>
                  <AnalysisParameters
                    initialThreshold={result.threshold}
                    initialMinPixels={result.minPixels}
                    disabled={busy}
                  />
                  {recalculateError && (
                    <p role="alert" className="text-sm text-[#a33432]">
                      {recalculateError}
                    </p>
                  )}
                  <Button type="submit" variant="primary" disabled={busy}>
                    {recalculating ? "Recalculating…" : "Recalculate"}
                  </Button>
                  {recalculating && (
                    <p role="status" className="text-xs text-[#60777b]">
                      Recalculating flood extent…
                    </p>
                  )}
                </form>
              )}
              <div className="border-t border-[#e3ecee] pt-4">
                <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#60777b]">
                  <Download
                    size={13}
                    aria-hidden="true"
                    className="text-[#12776f]"
                  />
                  Download results
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      onDownload(result.files.geojson, "extent.geojson")
                    }
                  >
                    GeoJSON
                  </Button>
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      onDownload(result.files.shapefile, "flood_extent.zip")
                    }
                  >
                    Shapefile
                  </Button>
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      onDownload(result.files.maskTif, "flood_mask.tif")
                    }
                  >
                    Mask TIFF
                  </Button>
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      onDownload(result.files.preview, "preview.png")
                    }
                  >
                    Preview PNG
                  </Button>
                </div>
              </div>
            </>
          )}
        </section>
  );
}
