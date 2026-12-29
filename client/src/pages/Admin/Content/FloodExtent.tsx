import { useContext, useEffect, useState } from "react";
import type { SubmitEvent } from "react";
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
import { errorMessage } from "../../../api/Api";
import {
  deleteAdminReports,
  getAdminReportDetail,
  getResultFile,
  isFloodResult,
  listAdminReports,
  renameAdminReport,
} from "../../../api/FloodExtent/FloodExtent";
import type {
  AdminFloodReport,
  AdminFloodReportDetail,
  AdminFloodReportPage,
  FloodFileKind,
} from "../../../api/FloodExtent/FloodExtent";
import Loader from "../../../components/common/TableLoader";
import PopupModal from "../../../components/common/PopupModal";
import { useAdmin } from "../../../utils/AdminContext";
import { floodGeoJsonToKml } from "../../../utils/watershed/boundaryDownload";

type DownloadKind = Exclude<FloodFileKind, "maskTif"> | "kml";

const resultFiles: { kind: DownloadKind; source: FloodFileKind; label: string; filename: string }[] = [
  { kind: "geojson", source: "geojson", label: "GeoJSON", filename: "extent.geojson" },
  { kind: "shapefile", source: "shapefile", label: "Shapefile", filename: "flood_extent.zip" },
  { kind: "kml", source: "geojson", label: "KML", filename: "extent.kml" },
  { kind: "preview", source: "preview", label: "Preview PNG", filename: "preview.png" },
];

function ResultDownloads({ report }: { report: AdminFloodReport }) {
  const [downloading, setDownloading] = useState<DownloadKind | null>(null);
  const files = report.results;
  if (!files || typeof files !== "object" || Array.isArray(files)) return <>N/A</>;

  const download = async (kind: DownloadKind, path: string, filename: string) => {
    setDownloading(kind);
    try {
      let blob = await getResultFile(path);
      if (kind === "kml") {
        const geoJson: unknown = JSON.parse(await blob.text());
        blob = new Blob([floodGeoJsonToKml(geoJson, report.name)], { type: "application/vnd.google-earth.kml+xml" });
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      toast.error(errorMessage(error, "Could not download the result file."));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="grid grid-cols-2 gap-2 w-[12.5rem]">
      {resultFiles.map(({ kind, source, label, filename }) => {
        const path: unknown = Object.entries(files).find(([key]) => key === source)?.[1];
        return <button
          key={kind}
          type="button"
          aria-label={`Download ${label} for ${report.name}`}
          disabled={downloading !== null || typeof path !== "string" || path.length === 0}
          onClick={() => { if (typeof path === "string") void download(kind, path, filename); }}
          className="rounded bg-gray-700 px-2 py-1 text-white hover:bg-gray-600 disabled:opacity-50"
        >
          {downloading === kind ? "Downloading..." : label}
        </button>;
      })}
    </div>
  );
}

function AdminPreview({ results }: { results: unknown }) {
  const files = results && typeof results === "object" && "files" in results ? results.files : null;
  const preview = files && typeof files === "object" && "preview" in files ? files.preview : null;

  return (
    <div className="mt-4 w-full min-h-[28rem]">
      <h3 className="font-semibold">Flood extent preview</h3>
      {typeof preview === "string" && preview
        ? <AdminPreviewImage key={preview} path={preview} />
        : <p role="alert" className="text-red-700">Preview: No preview image is available.</p>}
    </div>
  );
}

function AdminPreviewImage({ path }: { path: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    getResultFile(path, controller.signal).then((blob) => {
      if (!controller.signal.aborted) {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(reason, "Could not load the flood preview image."));
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  return (
    <>
      {!url && !error && <p role="status">Loading preview...</p>}
      {error && <p role="alert" className="text-red-700">Preview: {error}</p>}
      {url && !error && (
        <img
          src={url}
          alt="Flood extent analysis preview"
          className="mt-2 max-h-96 w-full object-contain"
          onError={() => setError("Could not display the flood preview image.")}
        />
      )}
    </>
  );
}

export default function FloodExtent() {
  const { isCollapsed } = useContext(NavCollapse);
  const { admin } = useAdmin();
  const canEdit = admin?.role === "superadmin";

  //? ─── Pages ───────────────────────────────────────────────────────────────
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pageData, setPageData] = useState<AdminFloodReportPage | null>(null);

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
    Map<string, AdminFloodReport>
  >(() => new Map());
  const [deleting, setDeleting] = useState<AdminFloodReport[] | null>(null);

  //? ─── Editing State ───────────────────────────────────────────────────────────────
  const [editing, setEditing] = useState<AdminFloodReport | null>(null);
  const [name, setName] = useState(""); //* name of the report being edited
  const [saving, setSaving] = useState(false);

  //? ─── Detail State: Holds the Id of report for preview (view)  ───────────────────────────────────────────────────────────────
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminFloodReportDetail | null>(null); //* details of the report being viewed

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setListError(null);
      try {
        const result = await listAdminReports(
          page,
          pageSize,
          email,
          controller.signal,
        );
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
        const result = await getAdminReportDetail(detailId, controller.signal);
        if (!controller.signal.aborted) setDetail(result);
      } catch (error) {
        if (!controller.signal.aborted) {
          setDetailError(errorMessage(error, "Could not load report details."));
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [detailId]);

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
      const result = await renameAdminReport(editing.id, nextName);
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
      setFormError(errorMessage(error, "Could not rename the report."));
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
      const result = await deleteAdminReports([...deletedIds]);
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
      setFormError(errorMessage(error, "Could not delete the selected reports."));
      setListRevision((value) => value + 1);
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
          Flood Extent Reports
        </h1>
      </header>

      <form onSubmit={handleSearch} className="mb-4 flex flex-wrap items-center justify-end gap-2">
        <div className="flex w-full max-w-md">
          <div className="relative min-w-0 flex-1">
            <label htmlFor="flood-search" className="sr-only">Search by email</label>
            <input id="flood-search" type="email" placeholder="Search by email..." value={search}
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
            onClick={() => { setFormError(""); setDeleting([...selectedReports.values()]); }}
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
                  "Index",
                  "Result",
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
                  <td className="break-all border border-gray-500 min-w-[13rem] px-4 py-3 ">
                    {report.user_email ?? "Unowned"}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {report.spectral_indices}
                  </td>
                  <td className="border border-gray-500 flex justify-center px-4 py-3">
                    <ResultDownloads report={report} />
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
                      onClick={() => setDetailId(report.id)} //* Triggers useEffect with detailId dependencies to load the report details of report.id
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
                          onClick={() => { setFormError(""); setDeleting([report]); }}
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
            {formError && <p role="alert" className="mt-3 text-sm text-red-400">{formError}</p>}
          </form>
        </PopupModal>
      )}

      {detailId && (
        <div className="fixed inset-0 z-[2000] overflow-y-auto bg-black/70 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-details-title"
            className="mx-auto max-w-4xl rounded-lg bg-white p-6 text-[#172e3b] shadow-xl"
          >
            <div className="flex items-center justify-between gap-4">
              <h2 id="report-details-title" className="text-xl font-semibold">
                {detail?.id === detailId ? detail.name : "Report details"}
              </h2>
              <button
                type="button"
                onClick={() => setDetailId(null)}
                className="rounded bg-gray-700 px-4 py-2 text-white"
              >
                Close
              </button>
            </div>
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
                <p className="mt-4"><strong>Index:</strong> {detail.spectral_indices}</p>
                <AdminPreview key={detail.id} results={detail.results} />
                {isFloodResult(detail.results) ? (
                  <dl className="mt-4 space-y-2">
                    <div><dt className="inline font-semibold">Threshold: </dt><dd className="inline">{detail.results.threshold}</dd></div>
                    <div><dt className="inline font-semibold">Minimum pixels: </dt><dd className="inline">{detail.results.minPixels}</dd></div>
                    <div><dt className="inline font-semibold">Polygons: </dt><dd className="inline">{detail.results.polygons}</dd></div>
                    <div><dt className="inline font-semibold">Flooded area: </dt><dd className="inline">{detail.results.areaHa === null ? "Not available" : `${detail.results.areaHa} ha`}</dd></div>
                  </dl>
                ) : (
                  <p role="alert" className="mt-4 text-red-700">Flood result details are unavailable or invalid.</p>
                )}
              </>
            ) : (
              <p role="status" className="mt-4">
                Loading report details...
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
