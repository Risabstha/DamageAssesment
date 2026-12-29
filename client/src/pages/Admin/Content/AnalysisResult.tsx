import { useContext, useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import { createPortal } from "react-dom";
import { isCancel } from "axios";
import {
  ChevronLeft,
  ChevronRight,
  Edit,
  Eye,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "react-toastify";
import { NavCollapse } from "../../../App";
import { ApiError, errorMessage } from "../../../api/Api";
import {
  deleteReports,
  getReportDetail,
  listReports,
  renameReport,
} from "../../../api/Admin/AnalysisResult";
import type {
  AdminReport,
  AdminReportDetail,
  AdminReportPage,
} from "../../../api/Admin/AnalysisResult";
import Loader from "../../../components/common/TableLoader";
import PopupModal from "../../../components/common/PopupModal";
import { ReportMap } from "../../../components/watershed/ReportPreview";
import ResultSummary from "../../../components/watershed/ResultSummary";
import { useAdmin } from "../../../utils/AdminContext";
import { extractGeometry } from "../../../utils/geometry";
import { downloadBoundaries } from "../../../utils/watershed/boundaryDownload";
import type { DownloadFormat } from "../../../utils/watershed/boundaryDownload";

function showUnexpectedError(error: unknown, fallback: string) {
  if (!isCancel(error) && !(error instanceof ApiError)) {
    toast.error(errorMessage(error, fallback));
  }
}

function GeometryDownload({ report }: { report: AdminReport }) {
  const [format, setFormat] = useState<DownloadFormat>("geojson");
  const [downloading, setDownloading] = useState(false);

  if (report.geometry == null) return <>N/A</>;

  const download = async () => {
    setDownloading(true);
    try {
      const geometry = extractGeometry(report.geometry);
      await downloadBoundaries([{ geometry, label: report.name }], format, `report-${report.id}`);
    } catch (error) {
      toast.error(errorMessage(error, "Could not download report geometry."));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex items-center justify-center gap-2">
      <select
        aria-label={`Geometry format for ${report.name}`}
        value={format}
        disabled={downloading}
        onChange={(event) => {
          const value = event.target.value;
          if (value === "geojson" || value === "kml" || value === "shapefile") setFormat(value);
        }}
        className="rounded border border-gray-600 bg-gray-800 p-1"
      >
        <option value="geojson">GeoJSON</option>
        <option value="shapefile">Shp.</option>
        <option value="kml">KML</option>
      </select>
      <button
        type="button"
        aria-label={`Download geometry for ${report.name}`}
        disabled={downloading}
        onClick={() => void download()}
        className="rounded bg-gray-700 px-3 py-1 text-white hover:bg-gray-600 disabled:opacity-50"
      >
        {downloading ? "Preparing..." : "Download"}
      </button>
    </div>
  );
}

export default function AnalysisResult() {
  const { isCollapsed } = useContext(NavCollapse);
  const { admin } = useAdmin();
  const canEdit = admin?.role === "superadmin";

  //? ─── Pages ───────────────────────────────────────────────────────────────
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pageData, setPageData] = useState<AdminReportPage | null>(null);

  //? ─── Loading ───────────────────────────────────────────────────────────────
  const [loading, setLoading] = useState(true);

  //? ─── Error ───────────────────────────────────────────────────────────────
  const [listError, setListError] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [detailError, setDetailError] = useState<string | null>(null);

  const [listRevision, setListRevision] = useState(0);

  //? ───  Search State ───────────────────────────────────────────────────────────────
  const [search, setSearch] = useState("");
  const [email, setEmail] = useState<string | null>(null); //* selected email for search

  //? ─── Ids for deletion ───────────────────────────────────────────────────────────────
  const [selectedReports, setSelectedReports] = useState<
    Map<string, AdminReport>
  >(() => new Map());
  const [deleting, setDeleting] = useState<AdminReport[] | null>(null);

  //? ─── Editing State ───────────────────────────────────────────────────────────────
  const [editing, setEditing] = useState<AdminReport | null>(null);
  const [name, setName] = useState(""); //* name of the report being edited
  const [saving, setSaving] = useState(false);

  //? ─── Detail State: Holds the Id of report for preview (view)  ───────────────────────────────────────────────────────────────
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminReportDetail | null>(null); //* details of the report being viewed
  const [mapLoading, setMapLoading] = useState(false);
  const [printChecking, setPrintChecking] = useState(false);
  const [printError, setPrintError] = useState("");
  const printRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setListError(null);
      try {
        const result = await listReports(
          page,
          pageSize,
          email,
          controller.signal,
        );
        console.log(result)
        if (!controller.signal.aborted) {
          if (page > Math.max(1, result.totalPages)) {
            setPage(Math.max(1, result.totalPages));
          } else {
            setPageData(result);
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setPageData(null);
          setListError(errorMessage(error, "Could not load reports."));
          showUnexpectedError(error, "Could not load reports.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [page, pageSize, email, listRevision]);

  //? When detailId state changes, fetch the report details of selected report via "detailId"
  useEffect(() => {
    if (!detailId) return;
    const controller = new AbortController();
    const load = async () => {
      setDetail(null);
      setDetailError(null);
      try {
        const result = await getReportDetail(detailId, controller.signal);
        if (!controller.signal.aborted) setDetail(result);
      } catch (error) {
        if (!controller.signal.aborted) {
          setDetailError(errorMessage(error, "Could not load report details."));
          showUnexpectedError(error, "Could not load report details.");
        }
      }
    };
    void load();
    return () => {
      controller.abort();
      printRequest.current?.abort();
    };
  }, [detailId]);

  const printReport = async () => {
    if (!detailId || printRequest.current || mapLoading) return;
    const controller = new AbortController();
    printRequest.current = controller;
    setPrintChecking(true);
    setPrintError("");
    try {
      await getReportDetail(detailId, controller.signal);
      if (!controller.signal.aborted) window.print();
    } catch (error) {
      if (!controller.signal.aborted) {
        setPrintError(errorMessage(error, "Could not verify access to this report."));
      }
    } finally {
      if (printRequest.current === controller) {
        printRequest.current = null;
        setPrintChecking(false);
      }
    }
  };

  const handleSearch = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextEmail = search.trim() || null;
    setPage(1);
    if (email === nextEmail && page === 1)
      setListRevision((value) => value + 1);
    setEmail(nextEmail);
  };

  //? Handles the renaming of a report: Renamed report name is updated in the list, selected reports, and detail view. ( instead of fetching every update)
  const handleRename = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || !canEdit || saving) return;
    const nextName = name.trim();
    if (nextName.length < 4 || nextName.length > 48) {
      setFormError("Report name must be between 4 and 48 characters.");
      return;
    }
    if (nextName === editing.name) {
      setFormError("Change the report name before saving.");
      return;
    }
    setSaving(true);
    try {
      const result = await renameReport(editing.id, nextName);
      setPageData(
        (current) =>
          current && {
            ...current,
            reports: current.reports.map((report) =>
              report.id === editing.id
                ? { ...report, name: result.name }
                : report,
            ),
          },
      );
      setSelectedReports((current) => {
        const selected = current.get(editing.id);
        if (!selected) return current;
        const next = new Map(current);
        next.set(editing.id, { ...selected, name: result.name });
        return next;
      });
      setDetail((current) =>
        current?.id === editing.id
          ? { ...current, name: result.name }
          : current,
      );
      setEditing(null);
      toast.success("Report renamed successfully.");
    } catch (error) {
      showUnexpectedError(error, "Could not rename the report.");
    } finally {
      setSaving(false);
    }
  };

  //? Handles the deletion of selected reports: Updates the selected reports, detail view, and list revision accordingly.
  //? When reports is deleted, fetch the result again and update the list to reflect the changes by adding new record on the list (  append to the list at bottom )
  const handleDelete = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!deleting?.length || !canEdit || saving) return;
    setSaving(true);
    try {
      const deletedIds = new Set(deleting.map((report) => report.id));
      const result = await deleteReports([...deletedIds]);
      setSelectedReports((current) => {
        const next = new Map(current);
        deletedIds.forEach((id) => next.delete(id));
        return next;
      });
      if (detailId && deletedIds.has(detailId)) setDetailId(null);
      setDetail((current) =>
        current && deletedIds.has(current.id) ? null : current,
      );
      setDeleting(null);
      setListRevision((value) => value + 1);
      toast.success(
        `${result.deleted} ${result.deleted === 1 ? "report" : "reports"} deleted successfully.`,
      );
    } catch (error) {
      showUnexpectedError(error, "Could not delete the selected reports.");
    } finally {
      setSaving(false);
    }
  };

  const rows = pageData?.reports ?? [];
  const allVisibleSelected =
    rows.length > 0 && rows.every((report) => selectedReports.has(report.id));
  const someVisibleSelected = rows.some((report) =>
    selectedReports.has(report.id),
  );
  const selectVisible = (checked: boolean) => {
    setSelectedReports((current) => {
      const next = new Map(current);
      rows.forEach((report) => {
        if (checked) next.set(report.id, report);
        else next.delete(report.id);
      });
      return next;
    });
  };

  return (
    <div
      className={`p-4 md:p-6 lg:p-8 transition-all duration-300 ${isCollapsed ? "lg:ml-20" : "lg:ml-64"}`}
    >
      <header className="mb-8 [@media_screen_and_(max-width:700px)]:pr-12">
        {/* <h1 className="mb-6 text-2xl font-bold text-[#D3C5F6] lg:text-4xl">
          Damage Assesment
        </h1> */}
        <h1 className="font-bold text-white text-2xl lg:text-3xl">
          Analysis Results
        </h1>
      </header>

      <form onSubmit={handleSearch} className="mb-4 flex flex-wrap items-center justify-end gap-2">
        <div className="flex w-full max-w-md">
          <div className="relative min-w-0 flex-1">
            <label htmlFor="analysis-search" className="sr-only">Search by email</label>
            <input id="analysis-search" type="email" placeholder="Search by email..." value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="w-full rounded-l-xs border border-gray-600 bg-gray-800 py-2 pl-3 pr-12 text-white focus:border-blue-500 focus:outline-none" />
            {(email !== null || search) && (
              <button type="button" aria-label="Clear search" disabled={saving} onClick={() => {
                setSearch("");
                setEmail(null);
                setPage(1);
              }} className="absolute right-0 top-0 h-full rounded-full px-3 text-white hover:bg-gray-700 disabled:opacity-50">
                <X size={20} />
              </button>
            )}
          </div>
          <button type="submit" disabled={saving} aria-label="Search"
            className="rounded-r-full border border-gray-600 bg-gray-800 px-3 text-white hover:bg-gray-700 disabled:opacity-50">
            <Search size={20} />
          </button>
        </div>
      </form>

      {email !== null && (
        <p className="mb-4 text-sm text-gray-300">Results for {email}</p>
      )}
      {canEdit && selectedReports.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-gray-300">
          <span>{selectedReports.size} selected across pages and searches</span>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => setDeleting([...selectedReports.values()])}
            className="rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50"
          >
            Delete selected
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setSelectedReports(new Map())}
            className="rounded bg-gray-700 px-4 py-2 text-white disabled:opacity-50"
          >
            Clear selection
          </button>
        </div>
      )}

      {loading ? (
        <Loader />
      ) : listError ? (
        <p role="alert" className="py-8 text-center text-red-400">
          {listError}
        </p>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-gray-300">
          {email ? `No reports found for ${email}.` : "No reports found."}
        </p>
      ) : (
        <div className="overflow-x-auto ">
          <table className="max-w-[120rem] w-full min-w-[60rem] text-left text-sm text-gray-100">
            <thead className="border-y border-gray-500 text-xs uppercase">
              <tr>
                {canEdit && (
                  <th scope="col" className="border border-gray-500 px-4 py-4 text-center">
                    <input
                      type="checkbox"
                      aria-label="Select all reports on this page"
                      checked={allVisibleSelected}
                      ref={(element) => {
                        if (element)
                          element.indeterminate =
                            someVisibleSelected && !allVisibleSelected;
                      }}
                      onChange={(event) => selectVisible(event.target.checked)}
                    />
                  </th>
                )}
                {[
                  "SN",
                  "Report",
                  "Username",
                  "Email",
                  "Area (km²)",
                  "Geometry",
                  "Created",
                  "Updated",
                  "Actions",        //* every admin can use view/preview action of result
                ].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="border border-gray-500 px-4 py-4 text-center"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((report, index) => (
                <tr
                  key={report.id}
                  className="odd:bg-gray-900 hover:bg-gray-800"
                >
                  {canEdit && (
                    <td className="border border-gray-500 px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${report.name} (${report.id})`}
                        checked={selectedReports.has(report.id)}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelectedReports((current) => {
                            const next = new Map(current);
                            if (checked) next.set(report.id, report);
                            else next.delete(report.id);
                            return next;
                          });
                        }}
                      />
                    </td>
                  )}
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {(page - 1) * pageSize + index + 1}
                  </td>
                  <td className="break-all border border-gray-500 min-w-[10rem] px-4 py-3 ">
                    {report.name}
                  </td>
                  <td className="break-all border border-gray-500 min-w-[10rem] px-4 py-3 ">
                    {report.user_username ?? "Unowned"}
                  </td>
                  <td className="break-all border min-w-[13rem] border-gray-500 px-4 py-3 ">
                    {report.user_email ?? "Unowned"}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {report.area_km2.toLocaleString()}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    <GeometryDownload report={report} />
                  </td>
                  <td className="whitespace-nowrap border border-gray-500 px-4 py-3 text-center">
                    {report.created_at}
                  </td>
                  <td className="whitespace-nowrap border border-gray-500 px-4 py-3 text-center">
                    {report.updated_at}
                  </td>
                  <td className="whitespace-nowrap border border-gray-500 px-4 py-3 text-center">
                    <button
                      type="button"
                      aria-label={`View ${report.name}`}
                      title="View report"
                      onClick={() => {
                        setMapLoading(true);
                        setPrintError("");
                        setDetailId(report.id);
                      }}
                      className="rounded p-2 hover:bg-gray-700"
                    >
                      <Eye size={16} />
                    </button>
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          aria-label={`Rename ${report.name}`}
                          title="Rename report"
                          onClick={() => {
                            setEditing(report);
                            setName(report.name);
                            setFormError("");
                          }}
                          className="rounded p-2 hover:bg-gray-700"
                        >
                          <Edit size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${report.name}`}
                          title="Delete report"
                          onClick={() => setDeleting([report])}
                          className="rounded p-2 text-red-400 hover:bg-gray-700"
                        >
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageData && !listError && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4  lg:px-6  text-sm text-gray-300">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Previous page"
              disabled={saving || loading || page <= 1}
              onClick={() => setPage((value) => value - 1)}
              className="rounded bg-gray-700 p-1 disabled:opacity-50"
            >
              <ChevronLeft size={18} />
            </button>
            <span>
              Page {pageData.page} of {Math.max(1, pageData.totalPages)}
            </span>
            <button
              type="button"
              aria-label="Next page"
              disabled={saving || loading || page >= pageData.totalPages}
              onClick={() => setPage((value) => value + 1)}
              className="rounded bg-gray-700 p-1 disabled:opacity-50"
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <label className="lg:space-x-4 space-x-2">
            Show:{" "}
            <select
              value={pageSize}
              disabled={saving}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
              className="rounded border border-gray-600 bg-gray-800 p-1"
            >
              {[10, 20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
            <span>Total: {pageData.total}</span>
          </label>
        </div>
      )}

      {editing && canEdit && (
        <PopupModal
          isOpen={!!editing}
          title="Rename report"
          confirmText={saving ? "Saving..." : "Save"}
          cancelText="Cancel"
          onClose={() => {
            if (!saving) setEditing(null);
          }}
          formId="rename-report-form"
          width="max-w-md"
          isConfirmDisabled={saving}
          edit
        >
          <form
            id="rename-report-form"
            onSubmit={handleRename}
            className="w-full p-3"
          >
            <fieldset disabled={saving} className="space-y-4">
              <label className="block">
                Report name
                <input
                  required
                  minLength={4}
                  maxLength={48}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2"
                />
              </label>
              {formError && (
                <p role="alert" className="text-sm text-red-400">
                  {formError}
                </p>
              )}
            </fieldset>
          </form>
        </PopupModal>
      )}

      {deleting && canEdit && (
        <PopupModal
          isOpen={!!deleting}
          title="Delete reports"
          confirmText={saving ? "Deleting..." : "Delete"}
          cancelText="Cancel"
          onClose={() => {
            if (!saving) setDeleting(null);
          }}
          formId="delete-reports-form"
          width="max-w-md"
          isConfirmDisabled={saving}
          isDelete
        >
          <form
            id="delete-reports-form"
            onSubmit={handleDelete}
            className="w-full  text-center  p-3"
          >
            <p className="font-semibold text-red-500">
              {deleting.length === 1
                ? `Delete ${deleting[0].name} report?`
                : `Delete ${deleting.length} selected reports?`}
            </p>
            <p className="text-sm text-gray-400">
              This action cannot be undone.
            </p>
          </form>
        </PopupModal>
      )}

      {detailId && createPortal(
        <div
          className="admin-report-preview fixed inset-0 z-[2000] overflow-y-auto backdrop-blur-xs bg-black/70 p-4 print:static print:overflow-visible print:bg-white print:p-0 print:backdrop-blur-none"
          onClick={(event) => {
            if (event.target === event.currentTarget) setDetailId(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-details-title"
            className="mx-auto max-w-4xl rounded-lg bg-white p-6 text-[#172e3b] shadow-xl print:p-0 print:shadow-none print:[print-color-adjust:exact] print:[&_button]:hidden"
          >
            <div className="flex items-center justify-between gap-4">
              <h2 id="report-details-title" className="text-xl font-semibold">
                {detail?.id === detailId ? detail.name : "Report details"}
              </h2>
              <div className="flex gap-2 print:hidden">
                <button
                  type="button"
                  disabled={detail?.id !== detailId || mapLoading || printChecking}
                  onClick={() => void printReport()}
                  className="rounded bg-[#12776f] hover:bg-[#0f5e55] px-4 py-2 text-white disabled:opacity-50"
                >
                  {printChecking ? "Checking..." : "Save PDF"}
                </button>
                <button
                  type="button"
                  onClick={() => setDetailId(null)}
                  className="rounded bg-gray-700 px-4 py-2 text-white"
                >
                  Close
                </button>
              </div>
            </div>
            {printError && <p role="alert" className="mt-3 text-red-700 print:hidden">{printError}</p>}
            {detailError ? (
              <p role="alert" className="mt-4 text-red-700">
                {detailError}
              </p>
            ) : detail?.id === detailId ? (
              <>
                <p className="mt-2 text-sm">
                  Owner: {detail.user_username ?? "Unowned"}
                  {detail.user_email ? ` (${detail.user_email})` : ""} ·{" "}
                  {detail.created_at} UTC
                </p>
                <h3 className="mt-6 font-semibold">Land-cover map</h3>
                {mapLoading && (
                  <p role="status" className="text-sm print:hidden">
                    Loading report map...
                  </p>
                )}
                {/* Reusing the preview component for displaying the report map and results */}
                <ReportMap
                  geometry={detail.geometry}
                  overlay={detail.results.lulc_overlay}
                  baseMap="osm"
                  onLoadingChange={setMapLoading}
                />
                <ResultSummary
                  results={detail.results}
                  user={null}
                  reportId={null}
                  busy={false}
                  onSave={() => {}}
                  onPreview={() => {}}
                  onClick={() => {}}
                  preview
                />
              </>
            ) : (
              <p role="status" className="mt-4">
                Loading report details...
              </p>
            )}
          </section>
        </div>,
        document.body,
      )}
    </div>
  );
}
