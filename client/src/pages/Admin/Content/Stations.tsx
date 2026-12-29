import { useContext, useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Edit,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "react-toastify";
import { NavCollapse } from "../../../App";
import { errorMessage } from "../../../api/Api";
import {
  createStation,
  deleteStation,
  deleteStations,
  listAdminStations,
  listAdminStationsByStatus,
  searchAdminStations,
  setStationStatus,
  updateStation,
} from "../../../api/Station/HydrologyStationsApi";
import type {
  AdminStation,
  AdminStationPage,
  StationMetadataUpdate,
  StationStatusFilter,
} from "../../../api/Station/HydrologyStationsApi";
import PopupModal from "../../../components/common/PopupModal";
import Loader from "../../../components/common/TableLoader";
import { useAdmin } from "../../../utils/AdminContext";

type StationForm = {
  station_id: string;
  station_name: string;
  river_name: string;
  latitude: string;
  longitude: string;
  elevation: string;
  district: string;
  description: string;
};

const emptyForm: StationForm = {
  station_id: "",
  station_name: "",
  river_name: "",
  latitude: "",
  longitude: "",
  elevation: "",
  district: "",
  description: "",
};

const textFieldLabels = {
  station_name: "Station name",
  river_name: "River name",
  district: "District",
  description: "Description",
} as const;

// Returns an error for the first text field with anything besides letters, numbers and spaces.
function textFieldError(
  values: Partial<Record<keyof typeof textFieldLabels, string | null>>,
) {
  for (const [field, label] of Object.entries(textFieldLabels)) {
    const value = values[field as keyof typeof textFieldLabels];
    if (value && !/^[A-Za-z0-9\s]*$/.test(value))
      return `${label} can contain only letters, numbers and spaces.`;
  }
  return "";
}

const inputClass =
  "w-full rounded border border-gray-600 bg-gray-800 px-3 py-2 text-white focus:border-blue-500 focus:outline-none";

function formatDate(value: string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleString();
}

export default function Stations() {
  const { isCollapsed } = useContext(NavCollapse);
  const { admin } = useAdmin();
  const canManage = admin?.role === "admin" || admin?.role === "superadmin";
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pageData, setPageData] = useState<AdminStationPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StationStatusFilter>("all");
  const [selectedStations, setSelectedStations] = useState<
    Map<number, AdminStation>
  >(() => new Map());

  /*
   * mode controls the station form dialog:
   * "create" — opens the form to add a station.
   * "edit" — opens it to edit an existing station.
   * null — closes the dialog.
   * setMode changes between these states.
   */
  const [mode, setMode] = useState<"create" | "edit" | null>(null);
  const [editing, setEditing] = useState<AdminStation | null>(null);
  const [deleting, setDeleting] = useState<{
    stations: AdminStation[];
    bulk: boolean;
  } | null>(null);
  const [form, setForm] = useState<StationForm>(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setListError(null);
      try {
        const result = query
          ? await searchAdminStations(page, pageSize, query, controller.signal)
          : filter === "all"
            ? await listAdminStations(page, pageSize, controller.signal)
            : await listAdminStationsByStatus(
                filter,
                page,
                pageSize,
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
          setListError(errorMessage(error, "Could not load stations."));
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [page, pageSize, query, filter, revision]);

  const handleSearch = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextQuery = search.trim();
    if (nextQuery) setFilter("all");
    setPage(1);
    if (nextQuery === query && page === 1) setRevision((value) => value + 1);
    setQuery(nextQuery);
  };

  const setField = (field: keyof StationForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormError("");
    setMode("create");
  };

  const openEdit = (station: AdminStation) => {
    setEditing(station);
    setForm({
      station_id: String(station.station_id),
      station_name: station.station_name,
      river_name: station.river_name ?? "",
      latitude: station.latitude?.toString() ?? "",
      longitude: station.longitude?.toString() ?? "",
      elevation: station.river_bed_elevation?.toString() ?? "",
      district: station.district ?? "",
      description: station.description ?? "",
    });
    setFormError("");
    setMode("edit");
  };

  const handleSave = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || saving || !mode) return;
    setFormError("");

    if (mode === "create") {
      const stationId = Number(form.station_id);
      if (!Number.isSafeInteger(stationId) || stationId < 1) {
        setFormError("Station ID must be a positive integer.");
        return;
      }
      const stationName = form.station_name.trim();
      if (!stationName || stationName.length > 255) {
        setFormError("Station name must be 1 to 255 characters.");
        return;
      }
      const latitude = Number(form.latitude);
      const longitude = Number(form.longitude);
      if (!form.latitude.trim() || !(Math.abs(latitude) <= 90)) {
        setFormError("Latitude must be between -90 and 90.");
        return;
      }
      if (!form.longitude.trim() || !(Math.abs(longitude) <= 180)) {
        setFormError("Longitude must be between -180 and 180.");
        return;
      }
      const input: Parameters<typeof createStation>[0] = {
        station_id: stationId,
        station_name: stationName,
        latitude,
        longitude,
      };
      for (const field of ["river_name", "district", "description"] as const) {
        const value = form[field].trim();
        if (value) input[field] = value;
      }
      const textError = textFieldError(input);
      if (textError) {
        setFormError(textError);
        return;
      }
      if (form.elevation.trim()) {
        const elevation = Number(form.elevation);
        if (!Number.isFinite(elevation) || elevation < 1) {
          setFormError(
            "River-bed elevation must be at least 1 when adding a station.",
          );
          return;
        }
        input.elevation = elevation;
      }
      setSaving(true);
      try {
        await createStation(input);
        setMode(null);
        setPage(1);
        setRevision((value) => value + 1);
        toast.success("Station added successfully.");
      } catch (error) {
        setFormError(errorMessage(error, "Could not add the station."));
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!editing) return;
    const name = form.station_name.trim();
    if (!name || name.length > 255) {
      setFormError("Station name must be 1 to 255 characters.");
      return;
    }
    const changes: StationMetadataUpdate = {};
    if (name !== editing.station_name) changes.station_name = name;
    for (const field of ["river_name", "district", "description"] as const) {
      const value = form[field].trim() || null;
      if (value !== editing[field]) changes[field] = value;
    }
    for (const field of ["latitude", "longitude"] as const) {
      const text = form[field].trim();
      if (!text) {
        if (editing[field] !== null) {
          setFormError(
            `${field === "latitude" ? "Latitude" : "Longitude"} cannot be cleared.`,
          );
          return;
        }
        continue;
      }
      const value = Number(text);
      const limit = field === "latitude" ? 90 : 180;
      if (!Number.isFinite(value) || value < -limit || value > limit) {
        setFormError(
          `${field === "latitude" ? "Latitude" : "Longitude"} must be between -${limit} and ${limit}.`,
        );
        return;
      }
      if (value !== editing[field]) changes[field] = value;
    }
    const elevationText = form.elevation.trim();
    if (!elevationText && editing.river_bed_elevation !== null) {
      setFormError("River-bed elevation cannot be cleared.");
      return;
    }
    if (elevationText) {
      const elevation = Number(elevationText);
      if (!Number.isFinite(elevation)) {
        setFormError("River-bed elevation must be a finite number.");
        return;
      }
      if (elevation !== editing.river_bed_elevation)
        changes.elevation = elevation;
    }
    // Only changed fields are checked, so older punctuated values don't block other edits.
    const textError = textFieldError(changes);
    if (textError) {
      setFormError(textError);
      return;
    }
    if (!Object.keys(changes).length) {
      setFormError("Change at least one field before saving.");
      return;
    }

    setSaving(true);
    try {
      await updateStation(editing.station_id, changes);
      if (changes.station_name) {
        const stationName = changes.station_name;
        setSelectedStations((current) => {
          const selected = current.get(editing.station_id);
          if (!selected) return current;
          const next = new Map(current);
          next.set(editing.station_id, {
            ...selected,
            station_name: stationName,
          });
          return next;
        });
      }
      setMode(null);
      setEditing(null);
      setRevision((value) => value + 1);
      toast.success("Station updated successfully.");
    } catch (error) {
      setFormError(errorMessage(error, "Could not update the station."));
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (station: AdminStation) => {
    if (!canManage || saving) return;
    setSaving(true);
    try {
      await setStationStatus(station.station_id, !station.is_active);
      setRevision((value) => value + 1);
      toast.success(
        station.is_active ? "Station deactivated." : "Station activated.",
      );
    } catch (error) {
      toast.error(errorMessage(error, "Could not update the station status."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!deleting || !canManage || saving) return;
    setSaving(true);
    try {
      const ids = deleting.stations.map((station) => station.station_id);
      if (deleting.bulk) await deleteStations(ids);
      else await deleteStation(ids[0]);
      setSelectedStations((current) => {
        const next = new Map(current);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setDeleting(null);
      setRevision((value) => value + 1);
      toast.success(
        ids.length === 1
          ? "Station deleted successfully."
          : `${ids.length} stations deleted successfully.`,
      );
    } catch (error) {
      setFormError(
        errorMessage(error, "Could not delete the selected stations."),
      );
      setRevision((value) => value + 1);
    } finally {
      setSaving(false);
    }
  };

  const rows = pageData?.stations ?? [];
  const allVisibleSelected =
    rows.length > 0 &&
    rows.every((station) => selectedStations.has(station.station_id));
  const someVisibleSelected = rows.some((station) =>
    selectedStations.has(station.station_id),
  );
  const selectVisible = (checked: boolean) => {
    setSelectedStations((current) => {
      const next = new Map(current);
      for (const station of rows) {
        if (checked) next.set(station.station_id, station);
        else next.delete(station.station_id);
      }
      return next;
    });
  };

  return (
    <div
      className={`p-4 md:p-6 lg:p-8 transition-all duration-300 ${isCollapsed ? "lg:ml-20" : "lg:ml-64"}`}
    >
      <header className="mb-8 lg:flex lg:flex-wrap items-center lg:justify-between gap-4 ">
        <h2 className="text-2xl lg:text-3xl font-bold text-white">
          Hydrology Stations
        </h2>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            disabled={saving}
            className="flex items-center gap-2 rounded bg-green-700 px-4 py-2 mt-3 lg:mt-0 justify-self-end text-white hover:bg-green-600 disabled:opacity-50"
          >
            <Plus size={18} /> Add station
          </button>
        )}
      </header>

      <div className="mb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <label className="text-sm text-gray-300 shrink-0 flex justify-end items-center">
          Filter stations
          <select
            value={filter}
            disabled={saving}
            onChange={(event) => {
              const value = event.target.value;
              if (
                value === "all" ||
                value === "active" ||
                value === "inactive"
              ) {
                setSearch("");
                setQuery("");
                setPage(1);
                setFilter(value);
              }
            }}
            className="ml-2 rounded border border-gray-600 bg-gray-800 px-3 py-2 text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30"
          >
            <option value="all">All stations</option>
            <option value="active">Status: active</option>
            <option value="inactive">Status: inactive</option>
          </select>
        </label>

        <form
          onSubmit={handleSearch}
          className="flex w-full lg:w-auto md:flex-1 min-w-0 gap-2 justify-end"
        >
          <div className="flex w-full max-w-md">
            <div className="relative min-w-0 flex-1">
              <label htmlFor="station-search" className="sr-only">
                Search by station ID or name
              </label>
              <input
                id="station-search"
                type="text"
                maxLength={255}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by station ID or name..."
                className="w-full rounded-l-xs border border-gray-600 bg-gray-800 py-2 pl-3 pr-12 text-white focus:border-blue-500 focus:outline-none"
              />
              {(query || search) && (
                <button
                  type="button"
                  aria-label="Clear search"
                  disabled={saving}
                  onClick={() => {
                    setSearch("");
                    setQuery("");
                    setPage(1);
                  }}
                  className="absolute right-0 top-0 h-full px-3 rounded-full text-white hover:bg-gray-700 disabled:opacity-50"
                >
                  <X size={20} />
                </button>
              )}
            </div>
            <button
              type="submit"
              aria-label="Search stations"
              disabled={saving}
              className="rounded-r-full border border-gray-600 bg-gray-800 px-3 text-white hover:bg-gray-700 disabled:opacity-50"
            >
              <Search size={20} />
            </button>
          </div>
        </form>
      </div>

      {query && (
        <p className="mb-4 text-sm text-gray-300">Results for {query}</p>
      )}
      {canManage && selectedStations.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-gray-300">
          <span>
            {selectedStations.size} selected across pages, filters and searches
          </span>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => {
              setFormError("");
              setDeleting({
                stations: [...selectedStations.values()],
                bulk: true,
              });
            }}
            className="rounded bg-red-700 px-4 py-2 text-white hover:bg-red-600 disabled:opacity-50"
          >
            Delete selected
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setSelectedStations(new Map())}
            className="rounded bg-gray-700 px-4 py-2 text-white hover:bg-gray-600 disabled:opacity-50"
          >
            Clear selection
          </button>
        </div>
      )}

      {loading ? (
        <Loader />
      ) : listError ? (
        <div role="alert" className="py-8 text-center text-red-400">
          <p>{listError}</p>
          <button
            type="button"
            onClick={() => setRevision((value) => value + 1)}
            className="mt-3 rounded bg-gray-700 px-4 py-2 text-white"
          >
            Retry
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="py-12 text-center text-gray-300">No stations found.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[70rem] text-left text-sm text-gray-100">
            <thead className="border-y border-gray-500 text-xs uppercase">
              <tr>
                {canManage && (
                  <th
                    scope="col"
                    className="border border-gray-500 px-4 py-4 text-center"
                  >
                    <input
                      type="checkbox"
                      aria-label="Select all stations on this page"
                      checked={allVisibleSelected}
                      disabled={saving || loading}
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
                  "Station ID",
                  "Station",
                  "River",
                  "Coordinates",
                  "River-bed elevation",
                  "District",
                  "Status",
                  "Updated",
                  "Actions",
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
              {rows.map((station, index) => (
                <tr
                  key={station.station_id}
                  className="odd:bg-gray-900 hover:bg-gray-800"
                >
                  {canManage && (
                    <td className="border border-gray-500 px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${station.station_name} (${station.station_id})`}
                        checked={selectedStations.has(station.station_id)}
                        disabled={saving || loading}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelectedStations((current) => {
                            const next = new Map(current);
                            if (checked) next.set(station.station_id, station);
                            else next.delete(station.station_id);
                            return next;
                          });
                        }}
                      />
                    </td>
                  )}
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {(page - 1) * pageSize + index + 1}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {station.station_id}
                  </td>
                  <td className="border border-gray-500 px-4 py-3">
                    {station.station_name}
                  </td>
                  <td className="border border-gray-500 px-4 py-3">
                    {station.river_name ?? "Not provided"}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {station.latitude === null || station.longitude === null
                      ? "Not provided"
                      : `${station.latitude}, ${station.longitude}`}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {station.river_bed_elevation === null
                      ? "Not provided"
                      : `${station.river_bed_elevation} m`}
                  </td>
                  <td className="border border-gray-500 px-4 py-3">
                    {station.district ?? "Not provided"}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {station.is_active ? "Active" : "Inactive"}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {formatDate(station.metadata_updated_at)}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center whitespace-nowrap">
                    {canManage && (
                      <>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleStatus(station)}
                          className="rounded px-2 py-1 text-blue-300 hover:bg-gray-700 disabled:opacity-50"
                        >
                          {station.is_active ? "Deactivate" : "Activate"}
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => openEdit(station)}
                          aria-label={`Edit ${station.station_name}`}
                          title="Edit station"
                          className="rounded p-2 hover:bg-gray-700 disabled:opacity-50"
                        >
                          <Edit size={16} />
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            setFormError("");
                            setDeleting({ stations: [station], bulk: false });
                          }}
                          aria-label={`Delete ${station.station_name}`}
                          title="Delete station"
                          className="rounded p-2 text-red-400 hover:bg-gray-700 disabled:opacity-50"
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
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 text-sm text-gray-300">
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
          <label className="space-x-2">
            Show:
            <select
              value={pageSize}
              disabled={saving || loading}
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

      {mode && canManage && (
        <PopupModal
          isOpen
          title={mode === "create" ? "Add station" : "Edit station"}
          confirmText={saving ? "Saving..." : "Save"}
          cancelText="Cancel"
          formId="station-form"
          edit={mode === "edit"}
          isConfirmDisabled={saving}
          onClose={() => {
            if (!saving) {
              setMode(null);
              setEditing(null);
            }
          }}
        >
          <form
            id="station-form"
            onSubmit={handleSave}
            className="w-full space-y-3 px-3 pb-3"
          >
            {mode === "create" ? (
              <label className="block text-sm">
                Station ID (DHM)
                <input
                  className={inputClass}
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={form.station_id}
                  onChange={(event) =>
                    setField("station_id", event.target.value)
                  }
                />
              </label>
            ) : (
              <p className="text-sm text-gray-300">
                Station ID: {form.station_id}
              </p>
            )}
            <label className="block text-sm">
              Station name
              <input
                className={inputClass}
                required
                maxLength={255}
                value={form.station_name}
                onChange={(event) =>
                  setField("station_name", event.target.value)
                }
              />
            </label>
            <label className="block text-sm">
              River name{mode === "create" ? " (optional)" : ""}
              <input
                className={inputClass}
                maxLength={255}
                value={form.river_name}
                onChange={(event) => setField("river_name", event.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                Latitude
                <input
                  className={inputClass}
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  required={mode === "create"}
                  value={form.latitude}
                  onChange={(event) => setField("latitude", event.target.value)}
                />
              </label>
              <label className="block text-sm">
                Longitude
                <input
                  className={inputClass}
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  required={mode === "create"}
                  value={form.longitude}
                  onChange={(event) =>
                    setField("longitude", event.target.value)
                  }
                />
              </label>
            </div>
            <label className="block text-sm">
              District{mode === "create" ? " (optional)" : ""}
              <input
                className={inputClass}
                maxLength={100}
                value={form.district}
                onChange={(event) => setField("district", event.target.value)}
              />
            </label>
            <label className="block text-sm">
              Description{mode === "create" ? " (optional)" : ""}
              <textarea
                className={inputClass}
                rows={3}
                value={form.description}
                onChange={(event) =>
                  setField("description", event.target.value)
                }
              />
            </label>
            <label className="block text-sm">
              River-bed elevation (m){mode === "create" ? " (optional)" : ""}
              <input
                className={inputClass}
                type="number"
                step="any"
                min={mode === "create" ? "1" : undefined}
                value={form.elevation}
                onChange={(event) => setField("elevation", event.target.value)}
              />
            </label>
            {formError && (
              <p role="alert" className="text-sm text-red-400">
                {formError}
              </p>
            )}
          </form>
        </PopupModal>
      )}

      {deleting && canManage && (
        <PopupModal
          isOpen
          title={
            deleting.stations.length === 1
              ? "Delete station"
              : "Delete stations"
          }
          confirmText={saving ? "Deleting..." : "Delete"}
          cancelText="Cancel"
          formId="delete-station-form"
          isDelete
          isConfirmDisabled={saving}
          onClose={() => {
            if (!saving) setDeleting(null);
          }}
        >
          <form
            id="delete-station-form"
            onSubmit={handleDelete}
            className="w-full space-y-3 px-3 pb-3"
          >
            <p>
              Permanently delete{" "}
              {deleting.stations.length === 1
                ? "this station"
                : `these ${deleting.stations.length} stations`}
              ? Their CSV rows will also be removed.
            </p>
            <ul className="max-h-48 list-inside list-disc overflow-y-auto">
              {deleting.stations.map((station) => (
                <li key={station.station_id}>
                  {station.station_name} ({station.station_id})
                </li>
              ))}
            </ul>
            {formError && (
              <p role="alert" className="text-sm text-red-400">
                {formError}
              </p>
            )}
          </form>
        </PopupModal>
      )}
    </div>
  );
}
