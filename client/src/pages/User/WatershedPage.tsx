import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../../api/Api";
import * as authApi from "../../api/Auth/UserAuthApi";
import * as watershedApi from "../../api/watershed/WatershedApi";
import BoundaryControls from "../../components/watershed/BoundaryControls";
import ResultSummary from "../../components/watershed/ResultSummary";
import ReportPreview from "../../components/watershed/ReportPreview";
import AuthModal from "../../Auth/AuthModal";
import SavedReports from "../../components/watershed/SavedReports";
import Map from "../../components/watershed/Map";
import type { MapHandle } from "../../components/watershed/Map";
import WatershedLayout from "../../layouts/watershed/WatershedLayout";
import type {
  Geometry,
  MapLayers,
  Report,
  ReportHistory,
  Results,
} from "../../types/watershed";
import type { BaseMap } from "../../utils/watershed/baseMap";
import { toast } from "react-toastify";

const REPORTS_PER_PAGE = 10;
const MAX_BOUNDARIES = 3;

//?  "geometry" is GeoJSON Polygon or MultiPolygon  |||   "label" is the human-readable name shown in the UI for each polygon in the boundary list
//?  Where each label comes from
//*   1. Drawing on the map — onDraw      |||       2. Uploading a file — selectFile      |||     3. Opening a saved report — getSavedReport
type Selection = { geometry: Geometry; label: string };

const EMPTY_HISTORY: ReportHistory = {
  reports: [],
  page: 1,
  limit: REPORTS_PER_PAGE,
  total: 0,
  totalPages: 0,
};

export default function WatershedPage() {
  const mapRef = useRef<MapHandle>(null);
  const previewTrigger = useRef<HTMLElement | null>(null);
  const previewRequest = useRef(0);
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [selections, setSelections] = useState<Selection[]>([]);
  const selectionsRef = useRef<Selection[]>([]);
  const busyRef = useRef(false);
  const [name, setName] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [history, setHistory] = useState<ReportHistory>(EMPTY_HISTORY);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [user, setUser] = useState<authApi.User | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewAuthOpen, setPreviewAuthOpen] = useState(false);
  const [previewChecking, setPreviewChecking] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [baseMap, setBaseMap] = useState<BaseMap>("osm");
  const [layers, setLayers] = useState<MapLayers | null>(null);
  const [layersLoading, setLayersLoading] = useState(false);
  const layersRequest = useRef(0); //* identifies the latest analysis so a slower, older layers response is ignored

  //? Toast message on error
  // Fire the toast whenever `message` changes — never during render
  useEffect(() => {
    if (message) {
      toast.error(message, { position: "top-right", autoClose: 4000 });
    }
  }, [message]);


  //? building footprints and ward boundaries belong to one analysis, so they are removed whenever its results are
  const clearLayers = useCallback(() => {
    layersRequest.current++;
    setLayers(null);
    setLayersLoading(false);
  }, []);

  const updateSelections = useCallback(
    (next: Selection[], fit: boolean) => {
      selectionsRef.current = next;
      setSelections(next);
      setGeometry(null);
      setResults(null);
      setReportId(null);
      clearLayers();
      mapRef.current?.showGeometries(
        next.map((selection) => selection.geometry),
        fit,
      );
    },
    [clearLayers],
  );

  const onDraw = useCallback(
    (value: Geometry) => {
      if (busyRef.current) return;
      const current = selectionsRef.current;
      if (current.length >= MAX_BOUNDARIES) {
        setMessage(
          "Select at most 3 polygons. Remove one before adding another.",
        );
        return;
      }
      setMessage("");
      updateSelections(
        [
          ...current,
          { geometry: value, label: `Polygon ${current.length + 1}` },
        ],
        false,
      );
    },
    [updateSelections],
  );

  async function refresh(page = 1) {
    setHistoryBusy(true);
    try {
      const session = await authApi.getSession();
      let nextHistory = session.username
        ? await watershedApi.getReports(page, REPORTS_PER_PAGE)
        : EMPTY_HISTORY;
      if (
        session.username &&
        nextHistory.totalPages > 0 &&
        page > nextHistory.totalPages
      ) {
        nextHistory = await watershedApi.getReports(
          nextHistory.totalPages,
          REPORTS_PER_PAGE,
        );
      }
      if (nextHistory.total === 0) nextHistory = EMPTY_HISTORY;
      setUser(
        session.id === null
          ? null
          : { username: session.username, email: session.email },
      );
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

    const loadSession = async () => {
      try {
        const session = await authApi.getSession();

        const history = session.username
          ? await watershedApi.getReports(1, REPORTS_PER_PAGE)
          : EMPTY_HISTORY;

        if (active) {
          setUser(
            session.id === null
              ? null
              : { username: session.username, email: session.email },
          );

          setHistory(history);
        }
      } catch (error: unknown) {
        if (active) {
          setMessage(errorMessage(error, "Could not load session."));
        }
      } finally {
        if (active) {
          setSessionLoading(false);
        }
      }
    };

    void loadSession();

    return () => {
      active = false;
    };
  }, []);

  function showGeometry(value: Geometry) {
    mapRef.current?.showGeometry(value);
    setGeometry(value);
  }

  function clearBoundary() {
    updateSelections([], false);
    setName("");
    setMessage("");
  }

  // after file is selected auto upload to server for conversion to geometries
  async function selectFile(selected: File | undefined) {
    if (!selected || busyRef.current) return;
    setMessage("");
    if (selected.size > 20 * 1024 * 1024) {
      setMessage("File too large (maximum 20 MB).");
      return;
    }
    if (!/\.(geojson|json|zip)$/i.test(selected.name)) {
      setMessage("Choose a GeoJSON file or zipped shapefile.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const { geometries } = await watershedApi.uploadBoundary(selected);
      if (selectionsRef.current.length + geometries.length > MAX_BOUNDARIES) {
        setMessage(
          "Select at most 3 polygons. Remove one before adding this file.",
        );
        return;
      }
      updateSelections(
        [
          ...selectionsRef.current,
          ...geometries.map((geometry, index) => ({
            geometry,
            label:
              geometries.length > 1
                ? `${selected.name} (${index + 1})`
                : selected.name,
          })),
        ],
        true,
      );
    } catch (error) {
      setMessage(errorMessage(error, "Could not read the file."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function analyze() {
    if (busyRef.current) return;
    if (!selectionsRef.current.length) {
      setMessage("Choose a boundary before analyzing.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setMessage("");
    setResults(null);
    clearLayers();
    try {
      const geometries = selectionsRef.current.map(
        (selection) => selection.geometry,
      ); //* from selectionsRef useRef : we are using map() function to itterate and get geometry from each selection and store it in geometries array  and not select labels

      /*
      ? If there is one polygon, 
          * send one GeoJson 
                {
                  "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[...]]]
                  },
                  "name": "Kathmandu area"
                }
          * if multiple, send as an array of geometries
                {
                  "geometries": [
                    { "type": "Polygon", "coordinates": [[[...]]] },
                    { "type": "Polygon", "coordinates": [[[...]]] }
                  ],
                  "name": "Two sub-areas"
                } 
       */
      const boundary =
        geometries.length === 1
          ? { geometry: geometries[0], name }
          : { geometries, name }; //* name is empty if user doesn't provide one before analysis, but the backend will still save the report with a default name if the user is logged in
      const data = await watershedApi.analyzeWatershed(boundary); //* sends GeoJson with geometry and name
      showGeometry(data.geometry);
      setResults(data.results);
      setReportId(data.report_public_id);
      setLayers(data.layers);
      if (user) await refresh();
    } catch (error) {
      setMessage(errorMessage(error, "Analysis failed."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function authenticated(user: authApi.User) {
    setMessage("");
    setUser(user);
    setHistory(EMPTY_HISTORY);
    void refresh().catch((error: unknown) => {
      setMessage(
        errorMessage(
          error,
          "Signed in, but report history could not be loaded.",
        ),
      );
    });
  }

  async function logout() {
    previewRequest.current++;
    setPreviewChecking(false);
    setPreviewOpen(false);
    try {
      await authApi.logout();
      // Clear local state immediately — don't wait for the network
      setUser(null);
      setHistory(EMPTY_HISTORY);
      clearBoundary();
      setName("");
      // await refresh();
    } catch (error) {
      setMessage(errorMessage(error, "Could not sign out."));
    }
  }

  async function getSavedReport(id: string) {
    try {
      const report = await watershedApi.getReport(id);
      setName(report.name);
      selectionsRef.current = [
        { geometry: report.geometry, label: "Saved report boundary" },
      ];
      setSelections(selectionsRef.current);
      showGeometry(report.geometry);
      setResults(report.results);
      setReportId(report.id);
      setMessage("");
      clearLayers();
      const request = layersRequest.current;
      setLayersLoading(true);
      try {
        const reportLayers = await watershedApi.getReportLayers(id);

        if (layersRequest.current !== request) return;

        setLayers(reportLayers);
      } catch (error: unknown) {
        if (layersRequest.current !== request) return;

        const failure = {
          error: errorMessage(error, "Could not load map layers."),
        };

        setLayers({
          buildings: failure,
          wards: failure,
        });
      } finally {
        if (layersRequest.current === request) {
          setLayersLoading(false);
        }
      }
    } catch (error: unknown) {
      setMessage(errorMessage(error, "Could not open report."));
    }
  }

  async function deleteReport(id: string) {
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
      const renamed = await watershedApi.renameReport(report.id, newName);
      if (report.id === reportId) setName(renamed.name);
      setMessage("");
      await refresh(history.page);
    } catch (error) {
      setMessage(errorMessage(error, "Could not rename report."));
    } finally {
      setHistoryBusy(false);
    }
  }

  async function checkPreviewSession(print: boolean) {
    if (!user || previewChecking) return;
    if (!print)
      previewTrigger.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    const request = ++previewRequest.current;
    setPreviewChecking(true);
    setPreviewError("");
    try {
      const session = await authApi.getSession();
      if (request !== previewRequest.current) return;
      if (session.id === null) {
        setUser(null);
        setHistory(EMPTY_HISTORY);
        setPreviewOpen(false);
        setMessage(
          "Your session has expired. Sign in to preview or print reports.",
        );
        setPreviewAuthOpen(true);
        return;
      }
      setUser({ username: session.username, email: session.email });
      if (print) window.print();
      else setPreviewOpen(true);
    } catch (error) {
      if (request !== previewRequest.current) return;
      const message = errorMessage(error, "Could not verify your session.");
      if (print) setPreviewError(message);
      else setMessage(message);
    } finally {
      if (request === previewRequest.current) setPreviewChecking(false);
    }
  }

  function openPreview() {
    previewTrigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!user) {
      setMessage("");
      setPreviewAuthOpen(true);
    } else {
      void checkPreviewSession(false);
    }
  }

  return (
    <>
      <div
        className={`${previewOpen || !user ? "print:hidden" : undefined} bg-white `}
        inert={previewOpen}
      >
        <WatershedLayout
          sidebar={
            <>
              <BoundaryControls
                selections={selections}
                busy={busy} //* whether an analysis is in progress
                name={name} //* name of the report initially empty if new
                onNameChange={setName} //* called when the report name changes and updates setName state
                onFile={(selected) => void selectFile(selected)} //* called when a polygon file is selected and sends to server for file to geometry
                onClear={clearBoundary} //* called to clear the polygon from the map
                onRemove={(index) => {
                  setMessage("");
                  updateSelections(
                    selectionsRef.current.filter((_, i) => i !== index),
                    false,
                  );
                }}
                onAnalyze={() => void analyze()} //* called to analyze the polygon
              />
              {message && (
                <p
                  role="alert"
                  className="mt-2 mb-3 border-b mx-2 rounded-md bg-[#fff1ef] p-2.5 text-[.87rem] leading-[1.5] text-[#a33432] [overflow-wrap:anywhere]"
                >
                  {message}
                </p>
              )}
              {results && (
                <ResultSummary
                  results={results}
                  user={user?.username ?? null}
                  reportId={reportId}
                  busy={busy || sessionLoading || previewChecking}
                  onSave={() => void analyze()}
                  onPreview={openPreview}
                />
              )}

              <SavedReports
                user={user?.username ?? null}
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
            ref={mapRef} //* polygon geometry is displayed and controlled through this ref
            onDraw={onDraw}
            overlay={results?.lulc_overlay ?? null}
            baseMap={baseMap}
            onBaseMapChange={setBaseMap}
            layers={layers}
            layersLoading={layersLoading}
          />
        </WatershedLayout>
      </div>
      {!user && (
        <p className="hidden print:block">
          Sign in to preview or print reports.
        </p>
      )}
      {previewAuthOpen && (
        <AuthModal
          initialView="login"
          onClose={() => setPreviewAuthOpen(false)}
          onAuthenticated={(user) => {
            authenticated(user); //* after user sucessfully login : setUser is updated with username and user details
            setPreviewError("");
            setPreviewOpen(true);
          }}
        />
      )}
      {previewOpen && user && results && geometry && (
        <ReportPreview
          geometry={geometry}
          results={results}
          name={name}
          baseMap={baseMap}
          printChecking={previewChecking}
          printError={previewError}
          onPrint={() => void checkPreviewSession(true)}
          onClose={() => {
            previewRequest.current++;
            setPreviewChecking(false);
            setPreviewOpen(false);
            requestAnimationFrame(() => previewTrigger.current?.focus());
          }}
        />
      )}
    </>
  );
}
