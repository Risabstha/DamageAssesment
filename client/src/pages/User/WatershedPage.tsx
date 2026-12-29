import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../../api/Api";
import * as authApi from "../../api/Auth/UserAuthApi";
import * as watershedApi from "../../api/watershed/WatershedApi";
import * as floodApi from "../../api/FloodExtent/FloodExtent";
import { combineFloodExtent } from "../../utils/geometry";
import ReportPreview from "../../components/watershed/ReportPreview";
import AuthModal from "../../Auth/AuthModal";
import Map from "../../components/map/Map";
import type { MapHandle } from "../../components/map/Map";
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
import RightNav from "../../layouts/Nav/RightNav";
import RightFloodExtent from "../../layouts/Floodextent/RightFloodExtent";
import SideNav from "../../layouts/watershed/SideNav";
import type { WatershedSection } from "../../layouts/watershed/SideNav";
import { useAccount } from "../../stores/AccountContext";
import PopupModalUsers from "../../components/common/PopupModalUsers";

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

  const { account, setAccount } = useAccount();

  const mapRef = useRef<MapHandle>(null);
  const previewTrigger = useRef<HTMLElement | null>(null);
  const previewRequest = useRef(0);
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [selections, setSelections] = useState<Selection[]>([]);
  const selectionsRef = useRef<Selection[]>([]);
  const historyResult = useRef(false);
  const busyRef = useRef(false);
  const [name, setName] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [section, setSection] = useState<WatershedSection>("analysis");
  const [reportId, setReportId] = useState<string | null>(null);
  const [history, setHistory] = useState<ReportHistory>(EMPTY_HISTORY);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [reportToDelete, setReportToDelete] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [sessionLoading, setSessionLoading] = useState(true);
  const [busy, setBusy] = useState(false);        //* indicates whether the application is currently busy with an operation (analysis, file conversion to geoJSON, add flood polygons), used to disable interactions accordingly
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
      historyResult.current = false;
      selectionsRef.current = next;
      setSelections(next);
      setGeometry(null);
      setResults(null);
      setSection("analysis");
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
      setAccount(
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
           setAccount(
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

  function clearResult() {
    if (historyResult.current) {
      updateSelections([], false);
    }
    setResults(null);
    setReportId(null);
    setGeometry(null);
    clearLayers();
    setMessage("");
    setSection("history");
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

  async function addFloodBoundary(path: string, label: string) {
    if (busyRef.current) throw new Error("Wait for the current watershed operation to finish.");
    if (selectionsRef.current.length >= MAX_BOUNDARIES) {
      throw new Error("Select at most 3 polygons. Remove one before adding the flood extent.");
    }
    busyRef.current = true;
    setBusy(true);
    setMessage("");
    try {
      const blob = await floodApi.getResultFile(path);
      let geojson: unknown;
      try {
        geojson = JSON.parse(await blob.text());
      } catch {
        throw new Error("Flood result is not valid GeoJSON.");
      }
      const geometry = combineFloodExtent(geojson);
      const file = new File([JSON.stringify(geometry)], "flood-extent.geojson", { type: "application/geo+json" });
      if (file.size > 20 * 1024 * 1024) {
        throw new Error("Flood boundary is too large (maximum 20 MB).");
      }
      const { geometries } = await watershedApi.uploadBoundary(file);
      if (geometries.length !== 1) throw new Error("Could not validate the flood boundary.");
      if (selectionsRef.current.length >= MAX_BOUNDARIES) {
        throw new Error("Select at most 3 polygons. Remove one before adding the flood extent.");
      }
      updateSelections([...selectionsRef.current, { geometry: geometries[0], label }], true);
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
    setSection("analysis");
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
      historyResult.current = false;
      showGeometry(data.geometry);
      setResults(data.results);
      setSection("result");
      setReportId(data.report_public_id);
      setLayers(data.layers);
      if (account) await refresh();
    } catch (error) {
      setMessage(errorMessage(error, "Analysis failed."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function authenticated(account: authApi.User) {
    setMessage("");
    setAccount({ username: account.username, email: account.email });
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

  function signedOut() {
    previewRequest.current++;
    setPreviewChecking(false);
    setPreviewOpen(false);
    setAccount(null);
    setHistory(EMPTY_HISTORY);
    setReportToDelete(null);
    clearBoundary();
    setName("");
  }

  async function logout() {
    try {
      await authApi.logout();
      signedOut();
    } catch (error) {
      setMessage(errorMessage(error, "Could not sign out."));
    }
  }

  async function getSavedReport(id: string) {
    try {
      const report = await watershedApi.getReport(id);
      historyResult.current = true;
      setName(report.name);
      selectionsRef.current = [
        { geometry: report.geometry, label: "Saved report boundary" },
      ];
      setSelections(selectionsRef.current);
      showGeometry(report.geometry);
      setResults(report.results);
      setSection("result");
      setReportId(report.id);
      setMessage("");
      clearLayers();
      const request = layersRequest.current;
      setLayersLoading(true);
      try {
        const reportLayers = await watershedApi.getReportLayers(id);
        console.log(reportLayers)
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

  async function deleteReport() {
    if (!reportToDelete || historyBusy) return;
    setHistoryBusy(true);
    setMessage("");
    setDeleteError("");
    try {
      await watershedApi.deleteReport(reportToDelete);
      if (reportToDelete === reportId) setReportId(null);
      setHistory((current) => ({
        ...current,
        reports: current.reports.filter((report) => report.id !== reportToDelete),
      }));
      setReportToDelete(null);
      try {
        await refresh(history.page);
      } catch (error) {
        setMessage(errorMessage(error, "Report deleted, but history could not be refreshed."));
      }
    } catch (error) {
      setDeleteError(errorMessage(error, "Could not delete report."));
    } finally {
      setHistoryBusy(false);
    }
  }

  function reportNameValidation(name: string) {
    const trimmed = name.trim();
    if (trimmed.length < 4 || trimmed.length > 48) {
      throw new Error("Report name must be between 4 and 48 characters.");
    }
  }

  async function renameReport(report: Report, newName: string): Promise<string | null> {
    setHistoryBusy(true);
    setMessage("");
    try {
      reportNameValidation(newName);
      const renamed = await watershedApi.renameReport(report.id, newName);
      if (report.id === reportId) setName(renamed.name);
      setHistory((current) => ({
        ...current,
        reports: current.reports.map((item) =>
          item.id === report.id ? { ...item, name: renamed.name } : item,
        ),
      }));
      try {
        await refresh(history.page);
      } catch (error) {
        setMessage(errorMessage(error, "Report renamed, but history could not be refreshed."));
      }
      return null;
    } catch (error) {
      return errorMessage(error, "Could not rename report.") || "Could not rename report.";
    } finally {
      setHistoryBusy(false);
    }
  }

  async function checkPreviewSession(print: boolean) {
    if (!account || previewChecking) return;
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
        setAccount(null);
        setHistory(EMPTY_HISTORY);
        setPreviewOpen(false);
        setMessage(
          "Your session has expired. Sign in to preview or print reports.",
        );
        setPreviewAuthOpen(true);
        return;
      }
      setAccount({ username: session.username, email: session.email });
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
    if (!account) {
      setMessage("");
      setPreviewAuthOpen(true);
    } else {
      void checkPreviewSession(false);
    }
  }

  // //-------------------------------------------------------------
  // //? Right navigation panel for saved reports and result summary
  // //-------------------------------------------------------------
  // const navItems = [
  //   { id: "flood", label: "Flood Extent", icon: <BigWave />},
  //   { id: "building", label: "Building Detection", icon: <CpuAi /> },
  //   { id: "twin", label: "Digital Twin", icon:<BoxDashed />}
  // ];

  // const [activeTab, setActiveTab] = useState("flood");

  return (
    <>
      <div
        className={`${previewOpen || !account ? "print:hidden" : undefined} bg-white `}
        inert={previewOpen}
      >
        <WatershedLayout
          sidebar={<SideNav
            section={section}
            onSectionChange={setSection}
            selections={selections}
            busy={busy}
            name={name}
            setName={setName}
            // setMessage={setMessage}
            selectFile={selectFile}
            clearBoundary={clearBoundary}
            clearResult={clearResult}
            updateSelections={updateSelections}
            selectionsRef={selectionsRef}
            analyze={analyze}
            // message={message}
            results={results}
            account={account}
            reportId={reportId}
            sessionLoading={sessionLoading}
            previewChecking={previewChecking}
            openPreview={openPreview}
            history={history}
            historyBusy={historyBusy}
            changeHistoryPage={changeHistoryPage}
            authenticated={authenticated}
            logout={logout}
            getSavedReport={getSavedReport}
            renameReport={renameReport}
            deleteReport={(id) => {
              setDeleteError("");
              setReportToDelete(id);
            }}
          />}
          rightbar={<>
            {/* onSignedOut - callback function triggered when the user signs out, used to handle any cleanup or state updates
                onAuthenticated - callback function triggered when the user successfully authenticates, used to handle any state updates related to authentication.
                busy - indicates whether the application is currently busy with an operation, used to disable logout when operation is ongoing
            */}
            <RightNav busy={busy} onAuthenticated={authenticated} onSignedOut={signedOut} />
            <RightFloodExtent                                     //* when the flood extent tool is used, opens right sidebar for flood extent analysis
              key={account?.email ?? "signed-out"}
              signedIn={account !== null}
              watershedBusy={busy}
              onUseBoundary={addFloodBoundary}
            />
          </>}
        >
          <Map 
            ref={mapRef} //* polygon geometry is displayed and controlled through this ref
            onDraw={onDraw}
            overlay={results?.lulc_overlay ?? null}
            baseMap={baseMap}
            onBaseMapChange={setBaseMap}
            layers={layers}
            layersLoading={layersLoading}
            suspendAnalysisLayers={previewOpen || previewChecking || previewAuthOpen}       //* temporarily hides/suspends interactive analysis layers while preview is being checked or displayed.
          />
        </WatershedLayout>
      </div>
      {!account && (
        <p className="hidden print:block">
          Sign in to preview or print reports.
        </p>
      )}
      <PopupModalUsers
        isOpen={reportToDelete !== null}
        title="Delete report"
        confirmText="Delete"
        cancelText="Cancel"
        isDelete
        isLoading={historyBusy}
        onClose={() => {
          if (!historyBusy) setReportToDelete(null);
        }}
        onConfirm={() => void deleteReport()}
      >
        <p>Delete this report? This action cannot be undone.</p>
        {deleteError && (
          <p role="alert" className="mt-3 text-red-700">{deleteError}</p>
        )}
      </PopupModalUsers>
      {previewAuthOpen && (
        <AuthModal
          initialView="login"
          onClose={() => setPreviewAuthOpen(false)}
          onAuthenticated={(account) => {
            authenticated(account); //* after user sucessfully login : setAccount is updated with username and user details
            setPreviewError("");
            setPreviewOpen(true);
          }}
        />
      )}
      {previewOpen && account && results && geometry && (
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
