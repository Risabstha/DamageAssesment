import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../api/Api";
import * as authApi from "../api/AuthApi";
import * as watershedApi from "../api/WatershedApi";
import BoundaryControls from "../components/watershed/BoundaryControls";
import ResultSummary from "../components/watershed/ResultSummary";
import ReportPreview from "../components/watershed/ReportPreview";
import SavedReports from "../components/watershed/SavedReports";
import Map from "../components/watershed/Map";
import type { MapHandle } from "../components/watershed/Map";
import WatershedLayout from "../layouts/watershed/WatershedLayout";
import type { Geometry, Report, ReportHistory, Results } from "../types/watershed";
import { extractGeometry } from "../utils/geometry";
import type { BaseMap } from "../utils/watershed/baseMap";

const REPORTS_PER_PAGE = 10;
const EMPTY_HISTORY: ReportHistory = {
  reports: [], page: 1, limit: REPORTS_PER_PAGE, total: 0, totalPages: 0,
};

export default function WatershedPage() {
  const mapRef = useRef<MapHandle>(null);
  const previewTrigger = useRef<HTMLElement | null>(null);
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [boundaryFileName, setBoundaryFileName] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [reportId, setReportId] = useState<number | null>(null);
  const [history, setHistory] = useState<ReportHistory>(EMPTY_HISTORY);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [user, setUser] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [baseMap, setBaseMap] = useState<BaseMap>("osm");

  const onDraw = useCallback((value: Geometry) => {
    setGeometry(value);
    setFile(null);
    setBoundaryFileName(null);
    setResults(null);
    setReportId(null);
  }, []);

  async function refresh(page = 1) {
    setHistoryBusy(true);
    try {
      const session = await authApi.getSession();
      let nextHistory = session.username
        ? await watershedApi.getReports(page, REPORTS_PER_PAGE)
        : EMPTY_HISTORY;
      if (session.username && nextHistory.totalPages > 0 && page > nextHistory.totalPages) {
        nextHistory = await watershedApi.getReports(nextHistory.totalPages, REPORTS_PER_PAGE);
      }
      if (nextHistory.total === 0) nextHistory = EMPTY_HISTORY;
      setUser(session.username);
      setHistory(nextHistory);
    } finally {
      setHistoryBusy(false);
    }
  }

  async function changeHistoryPage(page: number) {
    setMessage("");
    try {
      await refresh(page);
    } catch (error) {
      setMessage(errorMessage(error, "Could not load report history."));
    }
  }

  useEffect(() => {
    let active = true;
    void authApi
      .getSession()
      .then(async (session) => {
        const history = session.username
          ? await watershedApi.getReports(1, REPORTS_PER_PAGE)
          : EMPTY_HISTORY;
        if (active) {
          setUser(session.username);
          setHistory(history);
        }
      })
      .catch((error: unknown) => {
        if (active) setMessage(errorMessage(error, "Could not load session."));
      })
      .finally(() => {
        if (active) setSessionLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function showGeometry(value: Geometry, fileName: string | null = null) {
    mapRef.current?.showGeometry(value);
    setGeometry(value);
    setFile(null);
    setBoundaryFileName(fileName);
  }

  function clearBoundary() {
    setGeometry(null);
    setFile(null);
    setBoundaryFileName(null);
    setName("");
    setResults(null);
    setReportId(null);
    mapRef.current?.clearGeometry();
  }

  async function selectFile(selected: File | undefined) {
    if (!selected) return;
    setMessage("");
    setResults(null);
    setReportId(null);
    if (selected.size > 20 * 1024 * 1024) {
      setMessage("File too large (maximum 20 MB).");
      return;
    }
    if (selected.name.toLowerCase().endsWith(".zip")) {
      setFile(selected);
      setBoundaryFileName(selected.name);
      setGeometry(null);
      mapRef.current?.clearGeometry();
      return;
    }
    if (!/\.(geojson|json)$/i.test(selected.name)) {
      setMessage("Choose a GeoJSON file or zipped shapefile.");
      return;
    }
    try {
      showGeometry(
        extractGeometry(JSON.parse(await selected.text()) as unknown),
        selected.name,
      );
    } catch (error) {
      setMessage(errorMessage(error, "Could not read the file."));
    }
  }

  async function analyze() {
    if (!geometry && !file) {
      setMessage("Choose a boundary before analyzing.");
      return;
    }
    setBusy(true);
    setMessage("");
    setResults(null);
    try {
      let boundary: { geometry: Geometry; name: string } | FormData;
      if (file) {
        boundary = new FormData();
        boundary.append("file", file);      //? for file we send the selected polygon file as FormData
        boundary.append("name", name);
      } else {
        if (!geometry) throw new Error("Choose a boundary before analyzing.");  
        boundary = { geometry, name };      //? for geometry we send the polygon data directly as an object
      }
      const data = await watershedApi.analyzeWatershed(boundary);
      showGeometry(data.geometry, boundaryFileName);
      setResults(data.results);
      setReportId(data.report_id);
      if (user) await refresh();
    } catch (error) {
      setMessage(errorMessage(error, "Analysis failed."));
    } finally {
      setBusy(false);
    }
  }

  function authenticated(username: string) {
    setMessage("");
    setUser(username);
    setHistory(EMPTY_HISTORY);
    void refresh().catch((error: unknown) => {
      setMessage(errorMessage(error, "Signed in, but report history could not be loaded."));
    });
  }

  async function logout() {
    try {
      await authApi.logout();
      clearBoundary();
      setName("");
      await refresh();
    } catch (error) {
      setMessage(errorMessage(error, "Could not sign out."));
    }
  }

  async function getSavedReport(id: number) {
    try {
      const report = await watershedApi.getReport(id);
      setName(report.name);
      showGeometry(report.geometry);
      setResults(report.results);
      setReportId(report.id);
      setMessage("");
    } catch (error) {
      setMessage(errorMessage(error, "Could not open report."));
    }
  }

  async function deleteReport(id: number) {
    if (!window.confirm("Delete this report?")) return;
    setHistoryBusy(true);
    try {
      await watershedApi.deleteReport(id);
      if (id === reportId) setReportId(null);
      await refresh(history.page);
    } catch (error) {
      setMessage(errorMessage(error, "Could not delete report."));
    } finally {
      setHistoryBusy(false);
    }
  }

  async function renameReport(report: Report) {
    const newName = window.prompt("Report name", report.name);
    if (newName === null) return;
    setHistoryBusy(true);
    try {
      await watershedApi.renameReport(report.id, newName);
      if (report.id === reportId) setName(newName);
      await refresh(history.page);
    } catch (error) {
      setMessage(errorMessage(error, "Could not rename report."));
    } finally {
      setHistoryBusy(false);
    }
  }

  return (
    <>
    <div className={previewOpen ? "print:hidden" : undefined} inert={previewOpen}>
    <WatershedLayout
      sidebar={
        <>
          <BoundaryControls
            fileName={boundaryFileName}                       //* name of polygon file to check if a file is selected
            hasGeometry={!!geometry}                          //* whether a polygon is drawn/ file is selected on the map
            busy={busy}                                       //* whether an analysis is in progress
            name={name}                                       //* name of the report initially empty if new
            onNameChange={setName}                            //* called when the report name changes and updates setName state
            onFile={(selected) => void selectFile(selected)}  //* called when a polygon file is selected
            onClear={clearBoundary}                           //* called to clear the polygon from the map
            onAnalyze={() => void analyze()}                  //* called to analyze the polygon
          />
          {message && (
            <p
              role="alert"
              className="mt-2 mb-3 rounded-md bg-[#fff1ef] p-2.5 text-[.87rem] leading-[1.5] text-[#a33432] [overflow-wrap:anywhere]"
            >
              {message}
            </p>
          )}
          {results && (
            <ResultSummary
              results={results}
              user={user}
              reportId={reportId}
              busy={busy}
              onSave={() => void analyze()}
              onPreview={() => {
                previewTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                setPreviewOpen(true);
              }}
            />
          )}

          <SavedReports
            user={user}
            reports={history.reports}
            page={history.page}
            totalPages={history.totalPages}
            busy={busy || historyBusy || sessionLoading}
            onPageChange={(page) => void changeHistoryPage(page)}
            onAuthenticated={authenticated}
            onLogout={() => void logout()}
            onOpen={(id) => void getSavedReport(id)}
            onRename={(report) => void renameReport(report)}
            onDelete={(id) => void deleteReport(id)}
          />
        </>
      }
    >
      <Map
        ref={mapRef}              //* polygon geometry is displayed and controlled through this ref
        onDraw={onDraw}
        overlay={results?.lulc_overlay ?? null}
        baseMap={baseMap}
        onBaseMapChange={setBaseMap}
      />
    </WatershedLayout>
    </div>
    {previewOpen && results && geometry && (
      <ReportPreview
        geometry={geometry}
        results={results}
        name={name}
        baseMap={baseMap}
        onClose={() => {
          setPreviewOpen(false);
          requestAnimationFrame(() => previewTrigger.current?.focus());
        }}
      />
    )}
    </>
  );
}
