import {
  useCallback,
  useEffect,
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
  FloodHistoryItem,
  FloodIndex,
  FloodResult,
} from "../../api/FloodExtent/FloodExtent";
import FloodExtentAnalysis from "../../components/FloodExtent/FloodExtentAnalysis";
import FloodExtentHistory from "../../components/FloodExtent/FloodExtentHistory";
import FloodExtentResult from "../../components/FloodExtent/FloodExtentResul";
import type { FloodSelectedReport } from "../../components/FloodExtent/FloodExtentResul";
import PopupModalUsers from "../../components/common/PopupModalUsers";
import { useMenuItem } from "../../stores/MenuItemContext";
import { useMenu } from "../../stores/menuContext";
import { Lock, Waves, X } from "lucide-react";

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

const REPORTS_PER_PAGE = 10;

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
  const [selected, setSelected] = useState<FloodSelectedReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [reportToDelete, setReportToDelete] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [recalculating, setRecalculating] = useState(false);
  const [recalculateError, setRecalculateError] = useState("");
  // const [message, setMessage] = useState("");
  // const [notice, setNotice] = useState("");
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
    // setMessage("");
    // setNotice("");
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
      setBoundaryMessage("");
      setRecalculateError("");
      setSection("results");
    } catch (error) {
      // setMessage(errorMessage(error, "Could not open flood report."));
    } finally {
      setBusy(false);
    }
  }

  function clearResult() {
    setSelected(null);
    setResult(null);
    // setMessage("");
    // setNotice("");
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
        // setMessage(`Choose a ${role.toUpperCase()} TIFF file.`);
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
    // setMessage("");
    // setNotice("");
    try {
      const response = await floodApi.analyze(config, files);
      setResult(response);
      setSelected({ id: response.jobId, index: response.index });
      setBoundaryMessage("");
      setRecalculateError("");
     // setNotice("Analysis saved.");
      setSection("results");
      void loadHistory(1);
    } catch (error) {
      // setMessage(errorMessage(error, "Could not analyze flood extent."));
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
    // setMessage("");
    // setNotice("");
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
      // setNotice("Flood extent recalculated.");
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

  async function renameReport(
    report: FloodHistoryItem,
    value: string,
  ): Promise<boolean> {
    const name = value.trim();
    if (name.length < 4 || name.length > 48 || name === report.name.trim()) {
      // setMessage("Enter a different report name between 4 and 48 characters.");
      return false;
    }
    setBusy(true);
    // setMessage("");
    // setNotice("");
    try {
      const response = await floodApi.rename(report.id, name);
      setSelected((current) =>
        current?.id === report.id
          ? { ...current, updated_at: undefined }
          : current,
      );
      setHistory((current) =>
        current
          ? {
              ...current,
              reports: current.reports.map((item) =>
                item.id === report.id ? { ...item, name: response.name } : item,
              ),
            }
          : current,
      );
      // setNotice("Report renamed.");
      void loadHistory(history?.page ?? 1);
      return true;
    } catch (error) {
      // setMessage(errorMessage(error, "Could not rename report."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function deleteReport() {
    if (!reportToDelete || busy || historyBusy) return;
    setBusy(true);
    // setMessage("");
    // setNotice("");
    setDeleteError("");
    try {
      await floodApi.deleteReport(reportToDelete);
      setHistory((current) =>
        current
          ? {
              ...current,
              reports: current.reports.filter(
                (report) => report.id !== reportToDelete,
              ),
            }
          : current,
      );
      setReportToDelete(null);
      if (selected?.id === reportToDelete) {
        setResult(null);
        setSelected(null);
        setBoundaryMessage("");
        setBoundaryError(false);
        setRecalculateError("");
        setSection("history");
      }
      //  setNotice("Report deleted.");
      void loadHistory(history?.page ?? 1);
    } catch (error) {
      setDeleteError(errorMessage(error, "Could not delete report."));
    } finally {
      setBusy(false);
    }
  }

  async function download(path: string, filename: string) {
    setBusy(true);
    // setMessage("");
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
      // setMessage(errorMessage(error, "Could not download result."));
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
        "Flood extent added to Damage Assessment boundaries. You can now use it in your analysis.",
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
      className="lg:absolute fixed right-0 top-0  z-[99999]   h-dvh w-full sm:w-[420px] lg:w-[400px]  
          lg:max-w-full space-y-5 overflow-y-auto  bg-white px-4 pb-5 text-[#183c40] shadow-xl 
          "
    >
      <div className="sticky  top-0 z-10 -mx-4 -mt-5 mb-1 border-b border-[#dce5e8] bg-white px-4 pt-5 pb-4 backdrop-blur-sm">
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
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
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
      {/* {message && (
        <p
          role="alert"
          className="rounded-md border-l-4 mt-10 border-[#a33432] bg-[#fff1ef] px-3 py-2.5 text-sm leading-5 text-[#a33432]"
        >
          {message}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-md border-l-4 mt-10 border-[#12776f] bg-[#edf8f3] px-3 py-2.5 text-sm leading-5 text-[#185e5a]"
        >
          {notice}
        </p>
      )} */}
      {signedIn && (
        <FloodExtentHistory
          visible={section === "history"}
          history={history}
          selectedId={selected?.id ?? null}
          busy={busy}
          historyBusy={historyBusy}
          historyError={historyError}
          onPageChange={(page) => void loadHistory(page)}
          onOpen={(id) => void openReport(id)}
          onRename={renameReport}
          onDelete={(id) => {
            setDeleteError("");
            setReportToDelete(id);
          }}
        />
      )}
      <FloodExtentAnalysis
        visible={section === "analysis"}
        signedIn={signedIn}
        busy={busy}
        index={index}
        setIndex={setIndex}
        roles={ROLES[index]}
        mode={mode}
        setMode={setMode}
        onSubmit={(event) => void runAnalysis(event)}
      />
      {selected && (
        <FloodExtentResult
          visible={section === "results"}
          selected={selected}
          result={result}
          busy={busy}
          watershedBusy={watershedBusy}
          recalculating={recalculating}
          recalculateError={recalculateError}
          boundaryMessage={boundaryMessage}
          boundaryError={boundaryError}
          headingRef={resultHeading}
          onClear={clearResult}
          onAddBoundary={() => {
            void addBoundary();
            setDmgAssessmentOpen(true);
          }}
          onRecalculate={(event) => void recalculate(event)}
          onDownload={(path, filename) => void download(path, filename)}
        />
      )}
      <PopupModalUsers
        isOpen={reportToDelete !== null}
        title="Delete flood report"
        confirmText="Delete"
        cancelText="Cancel"
        isDelete
        isLoading={busy}
        onClose={() => {
          if (!busy) setReportToDelete(null);
        }}
        onConfirm={() => void deleteReport()}
      >
        <p>
          Delete this flood analysis and its files? This action cannot be
          undone.
        </p>
        {deleteError && (
          <p role="alert" className="mt-3 text-red-700">
            {deleteError}
          </p>
        )}
      </PopupModalUsers>
    </aside>
  );
}
