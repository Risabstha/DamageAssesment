import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type SubmitEvent,
} from "react";
import { errorMessage } from "../../api/Api";
import * as floodApi from "../../api/FloodExtent/FloodExtent";
import type {
  BandRole,
  FloodConfig,
  FloodHistory,
  FloodIndex,
  FloodReport,
  FloodResult,
} from "../../api/FloodExtent/FloodExtent";
import Button from "../../components/common/Button";
import PreviewModal from "../../components/modal/PreviewModal";
import { useMenuItem } from "../../stores/MenuItemContext";
import { useMenu } from "../../stores/menuContext";
import {
  ChevronDown,
  ChevronRight,
  Download,
  History,
  Loader2,
  Lock,
  Map,
  Waves,
  X,
  ZoomIn,
} from "lucide-react";

const ROLES: Record<FloodIndex, BandRole[]> = {
  NDVI: ["red", "nir"],
  NDWI: ["green", "nir"],
  MNDWI: ["green", "swir"],
  NDWI_GAO: ["nir", "swir"],
};

const SECTIONS = [
  { value: "analysis", label: "Analysis" },
  { value: "history", label: "History" },
  { value: "results", label: "Results" },
] as const;
type FloodSection = (typeof SECTIONS)[number]["value"];

const inputClass =
  "w-full rounded-md border border-[#cbd5cc] bg-white px-3 py-2 text-sm text-[#183c40] transition-colors placeholder:text-[#60777b]/80 hover:border-[#12776f]/60 focus:border-[#12776f] focus:outline-none focus:ring-2 focus:ring-[#12776f]/20 disabled:cursor-not-allowed disabled:opacity-60";
const fileInputClass =
  "w-full cursor-pointer rounded-md border border-dashed border-[#cbd5cc] bg-white p-2 text-xs text-[#60777b] transition-colors file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-[#edf3f3] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#12776f] hover:border-[#12776f]/60 focus:border-[#12776f] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-[#cbd5cc]";
const labelClass = "flex flex-col gap-1.5 text-xs font-semibold text-[#183c40]";
const sectionHeadingClass =
  "flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]";
const REPORTS_PER_PAGE = 10;

function AnalysisParameters({
  initialThreshold,
  initialMinPixels,
  disabled = false,
}: {
  initialThreshold: number;
  initialMinPixels: number;
  disabled?: boolean;
}) {
  const thresholdId = useId();
  const pixelsId = useId();
  const pixelsHintId = useId();
  const [threshold, setThreshold] = useState(String(initialThreshold));
  const [minPixels, setMinPixels] = useState(String(initialMinPixels));
  const thresholdNumber = Number(threshold);
  const pixelsNumber = Number(minPixels);
  const thresholdSlider = Number.isFinite(thresholdNumber)
    ? Math.max(-1, Math.min(1, thresholdNumber))
    : 0;
  const pixelsSlider = Number.isFinite(pixelsNumber)
    ? Math.max(0, Math.min(800, pixelsNumber))
    : 0;



  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-lg border border-[#dce5e8] p-3.5">
        <label
          htmlFor={thresholdId}
          className="flex items-center justify-between gap-2 text-xs font-semibold text-[#183c40]"
        >
          Threshold
          <span className="rounded-md bg-[#edf3f3] px-2 py-0.5 font-mono text-[11px] font-medium text-[#12776f]">
            {threshold === "" ? "—" : threshold}
          </span>
        </label>
        <input
          type="range"
          min="-1"
          max="1"
          step="any"
          value={thresholdSlider}
          onChange={(event) => {
            const value = event.target.value;
            setThreshold(value === "" ? "" : Number(value).toFixed(2));
          }}
          disabled={disabled}
          aria-label="Threshold slider"
          className="mt-2 w-full cursor-pointer accent-[#12776f] disabled:cursor-not-allowed disabled:opacity-50"
        />
        <input
          id={thresholdId}
          className={inputClass}
          name="threshold"
          type="number"
          min="-1"
          max="1"
          step="any"
          value={threshold}
          onChange={(event) => setThreshold(event.target.value)}
          required
          disabled={disabled}
        />
        <p className="text-xs leading-5 text-[#60777b]">
          Threshold ranges from -1 to 1.
        </p>
      </div>
      <div className="space-y-2 rounded-lg border border-[#dce5e8] p-3.5">
        <label
          htmlFor={pixelsId}
          className="flex items-center justify-between gap-2 text-xs font-semibold text-[#183c40]"
        >
          Minimum pixels
          <span className="rounded-md bg-[#edf3f3] px-2 py-0.5 font-mono text-[11px] font-medium text-[#12776f]">
            {minPixels === "" ? "—" : minPixels}
          </span>
        </label>
        <input
          type="range"
          min="0"
          max="800"
          step="1"
          value={pixelsSlider}
          onChange={(event) => setMinPixels(event.target.value)}
          disabled={disabled}
          aria-label="Minimum pixels slider"
          aria-describedby={pixelsHintId}
          className="mt-2 w-full cursor-pointer accent-[#12776f] disabled:cursor-not-allowed disabled:opacity-50"
        />
        <input
          id={pixelsId}
          className={inputClass}
          name="minPixels"
          type="number"
          min="0"
          step="1"
          value={minPixels}
          onChange={(event) => setMinPixels(event.target.value)}
          required
          disabled={disabled}
          aria-describedby={pixelsHintId}
        />
        <p id={pixelsHintId} className="text-xs leading-5 text-[#60777b]">
          The slider covers 0–800 pixels. Enter larger values in the number
          field. Minimum pixels removes small patches.
          {pixelsNumber > 800 && " The current value exceeds the slider range."}
        </p>
      </div>
    </div>
  );
}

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

export default function RightFloodExtent({
  signedIn,
  watershedBusy,
  onUseBoundary,
}: {
  signedIn: boolean;
  watershedBusy: boolean;
  onUseBoundary: (path: string, label: string) => Promise<void>;
}) {
  const { openItems, setMenuItemOpen } = useMenuItem();
  const { menuOpen, setDmgAssessmentOpen } = useMenu();
  const panelOpen = openItems === "flood" && !menuOpen;
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (panelOpen) closeButton.current?.focus();
  }, [panelOpen]);
  const [index, setIndex] = useState<FloodIndex>("NDWI");
  const [mode, setMode] = useState<"stack" | "bands">("stack");
  const [section, setSection] = useState<FloodSection>("analysis");
  const [result, setResult] = useState<FloodResult | null>(null);
  const [selected, setSelected] = useState<{
    id: string;
    index: string;
    inputs?: FloodReport["inputs"];
    created_at?: string;
    updated_at?: string;
  } | null>(null);
  const [reportName, setReportName] = useState("");
  const [busy, setBusy] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [recalculateError, setRecalculateError] = useState("");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [boundaryMessage, setBoundaryMessage] = useState("");
  const [boundaryError, setBoundaryError] = useState(false);
  const [history, setHistory] = useState<FloodHistory | null>(null);
  const [historyBusy, setHistoryBusy] = useState(signedIn);
  const [historyError, setHistoryError] = useState("");
  const historyRequest = useRef(0);
  const historyButton = useRef<HTMLButtonElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (section === "results") resultHeading.current?.focus();
  }, [section]);

  const fetchHistory = useCallback((page: number, request: number) => {
    return floodApi
      .getHistory(page, REPORTS_PER_PAGE)
      .then(async (response) => {
        if (request !== historyRequest.current) return;
        if (page > 1 && page > response.totalPages) {
          response = await floodApi.getHistory(
            Math.max(1, response.totalPages),
            REPORTS_PER_PAGE,
          );
        }
        if (request === historyRequest.current) setHistory(response);
      })
      .catch((error: unknown) => {
        if (request === historyRequest.current)
          setHistoryError(errorMessage(error, "Could not load flood history."));
      })
      .finally(() => {
        if (request === historyRequest.current) setHistoryBusy(false);
      });
  }, []);

  const loadHistory = useCallback(
    (page: number) => {
      const request = ++historyRequest.current;
      setHistoryBusy(true);
      setHistoryError("");
      return fetchHistory(page, request);
    },
    [fetchHistory],
  );

  const cancelHistory = useCallback(() => {
    historyRequest.current++;
  }, []);

  useEffect(() => {
    if (signedIn) void fetchHistory(1, ++historyRequest.current);
    return cancelHistory;
  }, [signedIn, fetchHistory, cancelHistory]);

  async function openReport(id: string) {
    if (selected?.id === id && selected.inputs !== undefined) {
      setSection("results");
      return;
    }
    setBusy(true);
    setMessage("");
    setNotice("");
    try {
      const report = await floodApi.getReport(id);
      setSelected({
        id: report.id,
        index: report.spectral_indices,
        inputs: report.inputs,
        created_at: report.created_at,
        updated_at: report.updated_at,
      });
      setResult(
        floodApi.isFloodResult(report.results) &&
          report.results.jobId === report.id
          ? report.results
          : null,
      );
      setReportName(report.name);
      setBoundaryMessage("");
      setRecalculateError("");
      setSection("results");
    } catch (error) {
      setMessage(errorMessage(error, "Could not open flood report."));
    } finally {
      setBusy(false);
    }
  }

  function clearResult() {
    setSelected(null);
    setResult(null);
    setReportName("");
    setMessage("");
    setNotice("");
    setBoundaryMessage("");
    setBoundaryError(false);
    setRecalculateError("");
    setSection("history");
    historyButton.current?.focus();
  }

  async function runAnalysis(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const config: FloodConfig = {
      index,
      mode,
      threshold: Number(data.get("threshold")),
      minPixels: Number(data.get("minPixels")),
      ...(name ? { name } : {}),
    };
    const files: Partial<Record<BandRole | "stack" | "aoi", File>> = {};
    const requiredFiles: (BandRole | "stack")[] =
      mode === "stack" ? ["stack"] : ROLES[index];
    for (const role of requiredFiles) {
      const file = data.get(role);
      if (!(file instanceof File) || !file.name) {
        setMessage(`Choose a ${role.toUpperCase()} TIFF file.`);
        return;
      }
      files[role] = file;
    }
    const aoi = data.get("aoi");
    if (aoi instanceof File && aoi.name) files.aoi = aoi;
    if (mode === "stack") {
      config.bandMap = {};
      for (const role of ROLES[index])
        config.bandMap[role] = Number(data.get(`band-${role}`));
    }

    setBusy(true);
    setMessage("");
    setNotice("");
    try {
      const response = await floodApi.analyze(config, files);
      setResult(response);
      setSelected({ id: response.jobId, index: response.index });
      setBoundaryMessage("");
      setRecalculateError("");
      setReportName(name || `${index} flood analysis`);
      setNotice("Analysis saved.");
      setSection("results");
      void loadHistory(1);
    } catch (error) {
      setMessage(errorMessage(error, "Could not analyze flood extent."));
    } finally {
      setBusy(false);
    }
  }

  async function recalculate(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!result || selected?.inputs === null) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setRecalculating(true);
    setRecalculateError("");
    setMessage("");
    setNotice("");
    try {
      setResult(
        await floodApi.recalculate(
          result.jobId,
          Number(data.get("threshold")),
          Number(data.get("minPixels")),
        ),
      );
      setSelected((current) =>
        current ? { ...current, updated_at: undefined } : current,
      );
      setBoundaryMessage("");
      setNotice("Flood extent recalculated.");
      void loadHistory(history?.page ?? 1);
    } catch (error) {
      setRecalculateError(
        errorMessage(error, "Could not recalculate flood extent."),
      );
    } finally {
      setRecalculating(false);
      setBusy(false);
    }
  }

  async function renameReport(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const name = reportName.trim();
    if (!name) {
      setMessage("Enter a report name.");
      return;
    }
    setBusy(true);
    setMessage("");
    setNotice("");
    try {
      const response = await floodApi.rename(selected.id, name);
      setReportName(response.name);
      setSelected((current) =>
        current ? { ...current, updated_at: undefined } : current,
      );
      setHistory((current) =>
        current
          ? {
              ...current,
              reports: current.reports.map((report) =>
                report.id === selected.id
                  ? { ...report, name: response.name }
                  : report,
              ),
            }
          : current,
      );
      setNotice("Report renamed.");
      void loadHistory(history?.page ?? 1);
    } catch (error) {
      setMessage(errorMessage(error, "Could not rename report."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteReport() {
    if (
      !selected ||
      !window.confirm("Delete this flood analysis and its files?")
    )
      return;
    setBusy(true);
    setMessage("");
    setNotice("");
    try {
      await floodApi.deleteReport(selected.id);
      setResult(null);
      setSelected(null);
      setReportName("");
      setNotice("Report deleted.");
      setSection("history");
      historyButton.current?.focus();
      void loadHistory(history?.page ?? 1);
    } catch (error) {
      setMessage(errorMessage(error, "Could not delete report."));
      void loadHistory(history?.page ?? 1);
    } finally {
      setBusy(false);
    }
  }

  async function download(path: string, filename: string) {
    setBusy(true);
    setMessage("");
    try {
      const blob = await floodApi.getResultFile(path);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      setMessage(errorMessage(error, "Could not download result."));
    } finally {
      setBusy(false);
    }
  }

  async function addBoundary() {
    if (!result) return;
    setBusy(true);
    setBoundaryMessage("");
    setBoundaryError(false);
    try {
      await onUseBoundary(
        result.files.geojson,
        `Flood extent (${result.index})`,
      );
      setBoundaryMessage(
        "Flood extent added to watershed boundaries. Select Analyze Polygon to run the watershed analysis.",
      );
    } catch (error) {
      setBoundaryError(true);
      setBoundaryMessage(
        errorMessage(error, "Could not add flood extent as a boundary."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside
      hidden={!panelOpen}
      aria-labelledby="flood-extent-panel-title"
      className="absolute right-0 top-0 z-[9999] h-dvh w-[400px] max-w-full space-y-5 overflow-y-auto  bg-white px-4 pb-5 text-[#183c40] shadow-xl print:hidden"
    >
      <div className="sticky  top-0 z-10 -mx-4 -mt-5 mb-1 border-b border-[#dce5e8] bg-white/95 px-4 pt-5 pb-4 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#edf3f3] text-[#12776f]">
              <Waves size={18} aria-hidden="true" />
            </span>
            <h2
              id="flood-extent-panel-title"
              className="text-base font-bold leading-tight"
            >
              Flood extent analysis
            </h2>
          </div>
          <button
            ref={closeButton}
            type="button"
            aria-label="Close flood extent"
            onClick={() => {
              setMenuItemOpen("flood", false);
              // setMenuOpen(true);
            }}
            className="cursor-pointer rounded-md p-2 text-[#60777b] transition-colors hover:bg-[#edf3f3] hover:text-[#183c40] focus-visible:outline-2 focus-visible:outline-[#12776f]"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div
          role="group"
          aria-label="Flood extent sections"
          className="mt-4 flex gap-1 rounded-lg bg-[#edf3f3] p-1"
        >
          {SECTIONS.filter((item) => item.value !== "results" || selected).map(
            (item) => (
              <button
                key={item.value}
                ref={item.value === "history" ? historyButton : undefined}
                type="button"
                aria-pressed={section === item.value}
                aria-controls={`flood-${item.value}-section`}
                disabled={busy}
                onClick={() => setSection(item.value)}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  section === item.value
                    ? "bg-white text-[#12776f] shadow-sm"
                    : "text-[#60777b] enabled:hover:text-[#183c40]"
                }`}
              >
                {item.label}
              </button>
            ),
          )}
        </div>

        {!signedIn && (
          <p className="mt-3 flex items-start gap-2 rounded-md border-l-4 border-[#79500d] bg-[#fff4df] p-2.5 text-xs leading-5 text-[#79500d]">
            <Lock size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>
              Sign in using the History panel to run a flood analysis.
            </span>
          </p>
        )}
      </div>
      {message && (
        <p
          role="alert"
          className="rounded-md border-l-4 border-[#a33432] bg-[#fff1ef] px-3 py-2.5 text-sm leading-5 text-[#a33432]"
        >
          {message}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-md border-l-4 border-[#12776f] bg-[#edf8f3] px-3 py-2.5 text-sm leading-5 text-[#185e5a]"
        >
          {notice}
        </p>
      )}
      {signedIn && (
        <section
          id="flood-history-section"
          hidden={section !== "history"}
          className="space-y-3 mt-8 border-b border-[#dce5e8] pb-5"
          aria-labelledby="flood-history-heading"
        >
          <h3
            id="flood-history-heading"
            className={sectionHeadingClass}
          >
            <History size={14} aria-hidden="true" className="text-[#12776f]" />
            Flood history
          </h3>
          {historyBusy && (
            <p
              role="status"
              className="flex items-center gap-2 text-xs text-[#60777b]"
            >
              <Loader2 size={14} aria-hidden="true" className="animate-spin" />
              Loading flood history…
            </p>
          )}
          {historyError && (
            <div className="space-y-2">
              <p
                role="alert"
                className="rounded-md border-l-4 border-[#a33432] bg-[#fff1ef] px-3 py-2 text-xs leading-5 text-[#a33432]"
              >
                {historyError}
              </p>
              <Button
                variant="secondary"
                size="small"
                disabled={busy || historyBusy}
                onClick={() => void loadHistory(history?.page ?? 1)}
              >
                Retry history
              </Button>
            </div>
          )}
          {history && !historyError && (
            <>
              {history.reports.length === 0 && (
                <p className="rounded-lg border border-dashed border-[#dce5e8] p-4 text-center text-xs text-[#60777b]">
                  No flood reports yet.
                </p>
              )}
              <ul className="space-y-2">
                {history.reports.map((report) => (
                  <li key={report.id}>
                    <button
                      type="button"
                      disabled={busy || historyBusy}
                      onClick={() => void openReport(report.id)}
                      aria-current={
                        selected?.id === report.id ? "true" : undefined
                      }
                      aria-label={`${report.name}, ${report.spectral_indices}, created ${report.created_at} UTC`}
                      className={`group flex w-full items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected?.id === report.id
                          ? "border-[#12776f] bg-[#edf3f3]"
                          : "border-[#dce5e8] bg-white enabled:hover:border-[#12776f] enabled:hover:bg-[#edf3f3]"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-[#12776f]">
                          {report.name}
                        </span>
                        <span className="mt-0.5 block text-xs font-normal text-[#60777b]">
                          {report.spectral_indices} · {report.created_at} UTC
                        </span>
                      </span>
                      <ChevronRight
                        size={16}
                        aria-hidden="true"
                        className={`shrink-0 transition-colors ${
                          selected?.id === report.id
                            ? "text-[#12776f]"
                            : "text-[#60777b] group-hover:text-[#12776f]"
                        }`}
                      />
                    </button>
                  </li>
                ))}
              </ul>
              {history.totalPages > 0 && (
                <nav
                  aria-label="Flood history pages"
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy || historyBusy || history.page <= 1}
                    onClick={() => void loadHistory(history.page - 1)}
                  >
                    Previous
                  </Button>
                  <span aria-live="polite" className="text-[#60777b]">
                    Page {history.page} of {history.totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={
                      busy || historyBusy || history.page >= history.totalPages
                    }
                    onClick={() => void loadHistory(history.page + 1)}
                  >
                    Next
                  </Button>
                </nav>
              )}
            </>
          )}
        </section>
      )}
      <form
        id="flood-analysis-section"
        hidden={section !== "analysis"}
        aria-label="Flood analysis"
        onSubmit={(event) => void runAnalysis(event)}
        className="space-y-5"
      >
        <fieldset disabled={!signedIn || busy} className="space-y-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]">
                Report details
              </span>
              <span className="h-px flex-1 bg-[#e3ecee]" aria-hidden="true" />
            </div>
            <label className={labelClass}>
              Report name (optional)
              <input
                name="name"
                maxLength={200}
                className={inputClass}
                placeholder="e.g. Flood assessment"
              />
            </label>
            <label className={labelClass}>
              Spectral index
              <span className="relative block">
                <select
                  className={`${inputClass} appearance-none pr-9`}
                  value={index}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (
                      value === "NDWI" ||
                      value === "MNDWI" ||
                      value === "NDVI" ||
                      value === "NDWI_GAO"
                    )
                      setIndex(value);
                  }}
                >
                  <option value="NDWI">NDWI (green / NIR)</option>
                  <option value="MNDWI">MNDWI (green / SWIR)</option>
                  <option value="NDVI">NDVI (red / NIR)</option>
                  <option value="NDWI_GAO">NDWI Gao (NIR / SWIR)</option>
                </select>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#60777b]"
                />
              </span>
            </label>
          </div>
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]">
                Imagery
              </span>
              <span className="h-px flex-1 bg-[#e3ecee]" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#183c40]">
                Imagery format
              </span>
              <div
                role="group"
                aria-label="Imagery format"
                className="grid grid-cols-2 gap-1 rounded-lg bg-[#edf3f3] p-1"
              >
                {(
                  [
                    { value: "stack", label: "Multiband TIFF" },
                    { value: "bands", label: "Separate band TIFFs" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={mode === option.value}
                    onClick={() => setMode(option.value)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      mode === option.value
                        ? "bg-white text-[#12776f] shadow-sm"
                        : "text-[#60777b] enabled:hover:text-[#183c40]"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            {mode === "stack" ? (
              <>
                <label className={labelClass}>
                  Multiband TIFF
                  <input
                    className={fileInputClass}
                    name="stack"
                    type="file"
                    accept=".tif,.tiff"
                    required
                  />
                </label>
                <p className="text-xs leading-5 text-[#60777b]">
                  Enter 1-based band numbers for the selected index.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  {ROLES[index].map((role, position) => (
                    <label key={role} className={labelClass}>
                      {role.toUpperCase()} band
                      <input
                        className={inputClass}
                        name={`band-${role}`}
                        type="number"
                        min="1"
                        step="1"
                        defaultValue={position + 1}
                        required
                      />
                    </label>
                  ))}
                </div>
              </>
            ) : (
              ROLES[index].map((role) => (
                <label key={role} className={labelClass}>
                  {role.toUpperCase()} TIFF
                  <input
                    className={fileInputClass}
                    name={role}
                    type="file"
                    accept=".tif,.tiff"
                    required
                  />
                </label>
              ))
            )}
            <label className={labelClass}>
              Area of interest GeoJSON (optional)
              <input
                className={fileInputClass}
                name="aoi"
                type="file"
                accept=".geojson,.json"
              />
              <span className="text-[11px] font-normal leading-4 text-[#60777b]">
                Must lie entirely inside the imagery.
              </span>
            </label>
          </div>
          <div className="space-y-4 border-t border-[#e3ecee] pt-4">
            <AnalysisParameters initialThreshold={0} initialMinPixels={20} />
            <div className="grid">
              <Button type="submit" disabled={busy || !signedIn}>
                {busy ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2
                      size={16}
                      aria-hidden="true"
                      className="animate-spin"
                    />
                    Working…
                  </span>
                ) : (
                  "Analyze flood extent"
                )}
              </Button>
            </div>
          </div>
        </fieldset>
      </form>

      {selected && (
        <section
          id="flood-results-section"
          hidden={section !== "results"}
          aria-labelledby="flood-result-heading"
          className="space-y-5"
        >
          <div className="flex items-center justify-between gap-3">
            <h3
              ref={resultHeading}
              id="flood-result-heading"
              tabIndex={-1}
              className={sectionHeadingClass}
            >
              <Map size={14} aria-hidden="true" className="text-[#12776f]" />
              Current result
            </h3>
            <Button
              variant="secondary"
              size="small"
              disabled={busy}
              onClick={clearResult}
            >
              Clear
            </Button>
          </div>
          <div className="space-y-1.5 rounded-lg bg-[#f2f7f7] px-3 py-2.5 text-xs leading-5 text-[#60777b]">
            <p>
              Job ID:{" "}
              <span className="break-all font-semibold text-[#183c40]">
                {selected.id}
              </span>{" "}
              · Index:{" "}
              <span className="font-semibold text-[#183c40]">
                {selected.index}
              </span>
            </p>
            {selected.created_at && (
              <p>
                Created {selected.created_at} UTC
                {selected.updated_at && ` · Updated ${selected.updated_at} UTC`}
              </p>
            )}
            {selected.inputs && (
              <p>
                Input:{" "}
                {selected.inputs.mode === "stack"
                  ? "multiband TIFF"
                  : "separate bands"}{" "}
                · Bands {selected.inputs.firstBand},{" "}
                {selected.inputs.secondBand} · AOI{" "}
                {selected.inputs.hasAoi ? "included" : "not included"}
              </p>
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
              <Preview
                key={`preview-${result.files.preview}`}
                path={result.files.preview}
              />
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
                    Polygons
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#183c40]">
                    {result.polygons}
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
              <div className="space-y-2">
                <div className="grid">
                  <Button
                    variant="secondary"
                    disabled={busy || watershedBusy}
                    onClick={() => {
                      void addBoundary();
                      setDmgAssessmentOpen(true);
                    }}
                  >
                    Use as watershed boundary
                  </Button>
                </div>
                <p className="text-xs leading-5 text-[#60777b]">
                  Adds all flood polygons as one boundary. Multiple boundaries
                  are analyzed where they overlap.
                </p>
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
                  onSubmit={(event) => void recalculate(event)}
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
                  <Button type="submit" variant="secondary" disabled={busy}>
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
                      void download(result.files.geojson, "extent.geojson")
                    }
                  >
                    GeoJSON
                  </Button>
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      void download(result.files.shapefile, "flood_extent.zip")
                    }
                  >
                    Shapefile
                  </Button>
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      void download(result.files.maskTif, "flood_mask.tif")
                    }
                  >
                    Mask TIFF
                  </Button>
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      void download(result.files.preview, "preview.png")
                    }
                  >
                    Preview PNG
                  </Button>
                </div>
              </div>
            </>
          )}
          <form
            onSubmit={(event) => void renameReport(event)}
            className="space-y-2 border-t border-[#e3ecee] pt-4"
          >
            <label className={labelClass}>
              Report name
              <input
                className={inputClass}
                value={reportName}
                onChange={(event) => setReportName(event.target.value)}
                maxLength={200}
                required
                disabled={busy}
              />
            </label>
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="secondary"
                size="small"
                disabled={busy}
              >
                Rename
              </Button>
              <Button
                variant="secondary"
                size="small"
                disabled={busy}
                onClick={() => void deleteReport()}
              >
                Delete
              </Button>
            </div>
          </form>
        </section>
      )}
    </aside>
  );
}
