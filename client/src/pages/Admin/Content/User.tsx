import { useContext, useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import { isCancel } from "axios";
import {
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Edit,
  Search,
  Trash2,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { NavCollapse } from "../../../App";
import { ApiError, errorMessage } from "../../../api/Api";
import {
  deleteUser,
  deleteUsers,
  findUserByEmail,
  listUsers,
  updateUser,
  verifyUser,
} from "../../../api/Admin/User";
import type {
  AdminUser,
  UserFilter,
  UserPage,
  UserRole,
} from "../../../api/Admin/User";
import { useAdmin } from "../../../utils/AdminContext";
import Loader from "../../../components/common/TableLoader";
import PopupModal from "../../../components/common/PopupModal";

function showUnexpectedError(error: unknown, fallback: string) {
  if (!isCancel(error) && !(error instanceof ApiError)) {
    toast.error(errorMessage(error, fallback));
  }
}

export default function User() {
  const { isCollapsed } = useContext(NavCollapse);
  const { admin, clearAdmin, refreshAdmin } = useAdmin();
  const navigate = useNavigate();

  //? ─── Pages ───────────────────────────────────────────────────────────────
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  //? ─── Filter State : Selected filter for user fetch ───────────────────────────────────────────────
  const [filter, setFilter] = useState<UserFilter>("all");
  const effectiveFilter =
    filter === "superadmin" && admin?.role === "admin" ? "all" : filter;

  //? ─── Table State ────────────────────────────────────────────────────────────────
  //? Handles the state of the user table, including pagination, loading, and errors
  const [pageData, setPageData] = useState<UserPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  //? ─── Search State ───────────────────────────────────────────────────────────────
  //? Handles searching users by email
  const [search, setSearch] = useState("");
  const [searchedEmail, setSearchedEmail] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<AdminUser | null>(null);
  const [searching, setSearching] = useState(false);
  const searchRequest = useRef<AbortController | null>(null);

  //? ─── Edit State ───────────────────────────────────────────────────────────────
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<UserRole | "">("");

  //? ─── Delete State ───────────────────────────────────────────────────────────────
  const [deleting, setDeleting] = useState<AdminUser | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deletingMany, setDeletingMany] = useState<string[] | null>(null);

  //? ─── Saving (save EDIT's) State ───────────────────────────────────────────────────────────────
  const [saving, setSaving] = useState(false);

  //? ─── Form Error State ───────────────────────────────────────────────────────────────
  const [formError, setFormError] = useState("");
  const [verifying, setVerifying] = useState<AdminUser | null>(null);

  //? ─── Initial fetch ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const controller = new AbortController(); //* AbortController() will trigger when the component unmounts or dependencies change ||| Changing pages or page size within the app does call the effect cleanup and abort().
    const load = async () => {
      setLoading(true);
      setListError(null);
      try {
        const result = await listUsers(
          page,
          pageSize,
          controller.signal,
          effectiveFilter,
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
          setListError(errorMessage(error, "Could not load users."));
          showUnexpectedError(error, "Could not load users.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [page, pageSize, revision, effectiveFilter]);

  useEffect(() => () => searchRequest.current?.abort(), []); //* Cleanup search request on component unmount

  const clearSearch = () => {
    searchRequest.current?.abort();
    searchRequest.current = null;
    setSearch("");
    setSearchedEmail(null);
    setSearchResult(null);
    setSearching(false);
  };

  //? ─── Search Handler ───────────────────────────────────────────────────────────────
  const handleSearch = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = search.trim();
    if (!email) {
      clearSearch();
      return;
    }

    setFilter("all");
    setPage(1);
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    setSearching(true);
    try {
      const user = await findUserByEmail(email, controller.signal);
      if (!controller.signal.aborted) {
        setSearchedEmail(email);
        setSearchResult(user);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiError && error.status === 404) {
          setSearchedEmail(email);
          setSearchResult(null);
        } else {
          showUnexpectedError(error, "Could not search users.");
        }
      }
    } finally {
      if (searchRequest.current === controller) {
        searchRequest.current = null;
        setSearching(false);
      }
    }
  };

  //? ─── Edit Handler ───────────────────────────────────────────────────────────────
  const openEdit = (user: AdminUser) => {
    setEditing(user);
    setUsername(user.username);
    setRole(user.role ?? "");
    setFormError("");
  };

  const applyUserUpdate = (
    id: string,
    changes: Partial<Pick<AdminUser, "username" | "role" | "email_verified">>,
  ) => {
    setSearchResult((current) =>
      current?.id === id ? { ...current, ...changes } : current,
    );
    if (!pageData) return;
    const updated = pageData.users.map((user) =>
      user.id === id ? { ...user, ...changes } : user,
    );
    const users = updated.filter((user) => {
      if (effectiveFilter === "all") return true;
      if (effectiveFilter === "verified") return user.email_verified;
      if (effectiveFilter === "unverified") return !user.email_verified;
      return user.role === effectiveFilter;
    });
    const total = Math.max(0, pageData.total - (updated.length - users.length));
    const totalPages = Math.ceil(total / pageData.limit);
    setPageData({ ...pageData, users, total, totalPages });
    if (page > 1 && (users.length === 0 || page > totalPages)) {
      setPage(Math.max(1, Math.min(page - 1, totalPages)));
    }
  };

  const handleEdit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || admin?.role !== "superadmin" || saving) return;
    const nextUsername = username.trim();
    const changes: { username?: string; role?: UserRole } = {};
    if (nextUsername !== editing.username) changes.username = nextUsername;
    if (role && role !== editing.role) changes.role = role;
    if (!Object.keys(changes).length) {
      setFormError("Change the username or role before saving.");
      return;
    }

    setSaving(true);
    try {
      const result = await updateUser(editing.id, changes);
      setEditing(null);
      applyUserUpdate(editing.id, changes);
      toast.success(result.message);
      if (editing.id === admin.id) {
        if (changes.role === "user") {
          clearAdmin();
          navigate("/admin", { replace: true });
        } else {
          await refreshAdmin();
        }
      }
    } catch (error) {
      showUnexpectedError(error, "Could not update the user.");
    } finally {
      setSaving(false);
    }
  };

  //? ─── Delete Handler ───────────────────────────────────────────────────────────────
  const handleDelete = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!deleting || admin?.role !== "superadmin" || saving) return;
    setSaving(true);
    try {
      const result = await deleteUser(deleting.id);
      setDeleting(null);
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(deleting.id);
        return next;
      });
      toast.success(result.message);
      if (deleting.id === admin.id) {
        clearAdmin();
        navigate("/admin", { replace: true });
        return;
      }
      if (searchedEmail !== null) clearSearch();
      setRevision((value) => value + 1);
    } catch (error) {
      showUnexpectedError(error, "Could not delete the user.");
    } finally {
      setSaving(false);
    }
  };

  const handleBulkDelete = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!deletingMany?.length || admin?.role !== "superadmin" || saving) return;
    setSaving(true);
    try {
      const result = await deleteUsers(deletingMany);
      setDeletingMany(null);
      setSelectedIds((current) => {
        const next = new Set(current);
        deletingMany.forEach((id) => next.delete(id));
        return next;
      });
      toast.success(result.message);
      if (deletingMany.includes(admin.id)) {
        clearAdmin();
        navigate("/admin", { replace: true });
        return;
      }
      if (searchResult && deletingMany.includes(searchResult.id)) clearSearch();
      setRevision((value) => value + 1);
    } catch (error) {
      showUnexpectedError(error, "Could not delete the selected users.");
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!verifying || admin?.role !== "superadmin" || saving) return;
    setSaving(true);
    try {
      const result = await verifyUser(verifying.id);
      applyUserUpdate(verifying.id, { email_verified: true });
      setVerifying(null);
      toast.success(result.message);
    } catch (error) {
      showUnexpectedError(error, "Could not verify the user.");
    } finally {
      setSaving(false);
    }
  };

  const rows =
    searchedEmail === null
      ? (pageData?.users ?? [])
      : searchResult
        ? [searchResult]
        : [];
  const canEdit = admin?.role === "superadmin";
  const allVisibleSelected =
    rows.length > 0 && rows.every((user) => selectedIds.has(user.id));
  const someVisibleSelected = rows.some((user) => selectedIds.has(user.id));

  const selectVisible = (checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      rows.forEach((user) => {
        if (checked) next.add(user.id);
        else next.delete(user.id);
      });
      return next;
    });
  };

  return (
    <div
      className={`p-4 md:p-6 m lg:p-8 transition-all duration-300 ${isCollapsed ? "lg:ml-20" : "lg:ml-64"}`}
    >
      <header className="mb-8 compact:pr-12">
        {/* <h1 className="text-2xl lg:text-4xl font-bold text-[#D3C5F6] mb-6">
          Damage Assesment
        </h1> */}
        <h2 className="text-2xl lg:text-3xl font-bold text-white">Users</h2>
      </header>

      <div className="mb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <label className="text-sm text-gray-300 shrink-0 flex justify-end items-center">
        
        {/* <label className="text-sm text-gray-300 shrink-0 flex justify-end items-center"> */}
          Filter users
          <select
            value={effectiveFilter}
            disabled={saving}
            onChange={(event) => {
              const value = event.target.value;
              if (
                value === "all" ||
                value === "user" ||
                value === "admin" ||
                value === "superadmin" ||
                value === "verified" ||
                value === "unverified"
              ) {
                clearSearch();
                setPage(1);
                setFilter(value);
              }
            }}
            className="ml-2 rounded border border-gray-600 bg-gray-800 px-3 py-2 text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30"
          >
            <option value="all">All users</option>
            <option value="user">Role: user</option>
            <option value="admin">Role: admin</option>
            {canEdit && <option value="superadmin">Role: superadmin</option>}
            <option value="verified">Verified</option>
            <option value="unverified">Unverified</option>
          </select>
        </label>

        <form
          className="flex w-full lg:w-auto md:flex-1 min-w-0 gap-2 justify-end"
          onSubmit={handleSearch}
        >
          <label className="relative w-full min-w-0 max-w-md">
            <span className="sr-only">Search by email</span>

            <input
              type="email"
              disabled={saving}
              placeholder="Search by email..."
              value={search}
              onChange={(event) => {
                const value = event.target.value;
                clearSearch();
                setSearch(value);
              }}
              className="w-full rounded-lg bg-gray-700 py-2 pl-3 pr-12 text-white placeholder:text-gray-300 border border-transparent transition-all focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30"
            />

            <button
              type="submit"
              disabled={saving}
              aria-label="Search"
              className="absolute right-0 top-1/2 -translate-y-1/2 rounded-r-lg bg-gray-500/50 hover:bg-gray-400/50 py-2.5 px-4 text-white disabled:opacity-50"
            >
              <Search size={20} />
            </button>
          </label>

          {searchedEmail !== null && (
            <button
              type="button"
              disabled={saving}
              onClick={clearSearch}
              className="shrink-0 rounded-lg bg-gray-700 hover:bg-gray-400/50 px-2 py-2 text-white"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="lucide lucide-x preview-icon"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          )}
        </form>
      </div>

      {canEdit && selectedIds.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-gray-300">
          <span>{selectedIds.size} selected across pages and filters</span>
          <button
            type="button"
            disabled={saving || loading || searching}
            onClick={() => setDeletingMany([...selectedIds])}
            className="rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50"
          >
            Delete selected
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setSelectedIds(new Set())}
            className="rounded bg-gray-700 px-4 py-2 text-white"
          >
            Clear selection
          </button>
        </div>
      )}

      {searchedEmail === null && loading ? (
        // <p className="py-8 text-center text-gray-300">Loading users...</p>
        <Loader />
      ) : searchedEmail === null && listError ? (
        <p role="alert" className="py-8 text-center text-red-400">
          {listError}
        </p>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-gray-300">
          {searchedEmail === null ? (
            <div className="text-center py-12">
              <div className="mx-auto w-24 h-24 bg-gray-800 rounded-full flex items-center justify-center mb-4">
                <Search className="text-gray-400" size={32} />
              </div>
              <h3 className="text-lg font-medium text-white mb-2">
                No results found
              </h3>
              <p className="text-gray-400">
                Try adjusting your search or filter to find what you're looking
                for.
              </p>
            </div>
          ) : (
            <div className="text-center py-12">
              <div className="mx-auto w-24 h-24 bg-gray-800 rounded-full flex items-center justify-center mb-4">
                <Search className="text-gray-400" size={32} />
              </div>
              <h3 className="text-lg font-medium text-white mb-2">
                No results found for "{searchedEmail}"
              </h3>
              <p className="text-gray-400">
                Try adjusting your search or filter to find what you're looking
                for.
              </p>
            </div>
          )}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="max-w-[120rem] w-full min-w-[60rem] text-left text-sm text-gray-100">
            <thead className="border-y border-gray-500 text-xs uppercase">
              <tr>
                {canEdit && (
                  <th
                    scope="col"
                    className="border border-gray-500 px-4 py-4 text-center"
                  >
                    <input
                      type="checkbox"
                      aria-label={
                        searchedEmail === null
                          ? "Select all users on this page"
                          : "Select search result"
                      }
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
                <th
                  scope="col"
                  className="border text-center border-gray-500 px-4 py-4"
                >
                  SN
                </th>
                <th
                  scope="col"
                  className="border text-center border-gray-500 px-4 py-4"
                >
                  Username
                </th>
                <th
                  scope="col"
                  className="border text-center border-gray-500 px-4 py-4"
                >
                  Email
                </th>
                <th
                  scope="col"
                  className="border text-center border-gray-500 px-4 py-4"
                >
                  Verified
                </th>
                <th
                  scope="col"
                  className="border text-center border-gray-500 px-4 py-4"
                >
                  Created At
                </th>
                <th
                  scope="col"
                  className="border text-center border-gray-500 px-4 py-4"
                >
                  Updated At
                </th>
                {canEdit && (
                  <th
                    scope="col"
                    className="border text-center border-gray-500 px-4 py-4"
                  >
                    Role
                  </th>
                )}
                {canEdit && (
                  <th
                    scope="col"
                    className="border text-center border-gray-500 px-4 py-4"
                  >
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((user, index) => (
                <tr key={user.id} className="odd:bg-gray-900 hover:bg-gray-800">
                  {canEdit && (
                    <td className="border border-gray-500 px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${user.username} (${user.email})`}
                        checked={selectedIds.has(user.id)}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelectedIds((current) => {
                            const next = new Set(current);
                            if (checked) next.add(user.id);
                            else next.delete(user.id);
                            return next;
                          });
                        }}
                      />
                    </td>
                  )}
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {searchedEmail === null
                      ? (page - 1) * pageSize + index + 1
                      : 1}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 break-all">
                    {user.username}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 break-all">
                    {user.email}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {user.email_verified ? "Yes" : "No"}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {user.created_at}
                  </td>
                  <td className="border border-gray-500 px-4 py-3 text-center">
                    {user.updated_at}
                  </td>
                  {canEdit && (
                    <td className="border border-gray-500 text-center px-4 py-3">
                      {user.role ?? "Not provided"}
                    </td>
                  )}
                  {canEdit && (
                    <td className="border border-gray-500 px-4 py-3 text-center whitespace-nowrap">
                      {!user.email_verified && (
                        <button
                          type="button"
                          disabled={loading || searching}
                          onClick={() => setVerifying(user)}
                          aria-label={`Verify ${user.username}`}
                          title="Verify user"
                          className="rounded p-2 text-green-400 hover:bg-gray-700"
                        >
                          <CheckCircle size={16} />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={loading || searching}
                        onClick={() => openEdit(user)}
                        aria-label={`Edit ${user.username}`}
                        className="rounded p-2 hover:bg-gray-700"
                      >
                        <Edit size={16} />
                      </button>
                      <button
                        type="button"
                        disabled={loading || searching}
                        onClick={() => setDeleting(user)}
                        aria-label={`Delete ${user.username}`}
                        className="rounded p-2 text-red-400 hover:bg-gray-700"
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {searchedEmail === null && pageData && !listError && (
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
          title="Edit user"
          confirmText={saving ? "Saving..." : "Save"}
          cancelText="Cancel"
          onClose={() => {
            if (!saving) setEditing(null);
          }}
          formId="edit-user-form"
          width="max-w-md"
          isConfirmDisabled={saving}
          edit
        >
          <form
            id="edit-user-form"
            onSubmit={handleEdit}
            className="w-full p-3"
          >
            <fieldset disabled={saving} className="space-y-4">
              <label className="block">
                Username
                <input
                  required
                  minLength={3}
                  maxLength={50}
                  pattern="[A-Za-z0-9_ ]+"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2"
                />
              </label>
              <label className="block">
                Role
                <select
                  value={role}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (
                      value === "" ||
                      value === "user" ||
                      value === "admin" ||
                      value === "superadmin"
                    )
                      setRole(value);
                  }}
                  className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2"
                >
                  <option value="">Keep current role</option>
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                  <option value="superadmin">Superadmin</option>
                </select>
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
          title="Confirm Delete"
          confirmText={saving ? "Deleting..." : "Delete"}
          cancelText="Cancel"
          onClose={() => {
            if (!saving) setDeleting(null);
          }}
          formId="delete-user-form"
          width="max-w-sm"
          isConfirmDisabled={saving}
          isDelete
        >
          <form
            id="delete-user-form"
            onSubmit={handleDelete}
            className="w-full p-3 text-center"
          >
            <p className="mb-2 font-semibold text-red-500">
              Are you sure you want to delete {deleting.username} (
              {deleting.email})?
            </p>
            <p className="text-sm text-gray-400">
              This action cannot be undone.
            </p>
          </form>
        </PopupModal>
      )}

      {verifying && canEdit && (
        <PopupModal
          isOpen={!!verifying}
          title="Verify user"
          confirmText={saving ? "Verifying..." : "Verify"}
          cancelText="Cancel"
          onClose={() => {
            if (!saving) setVerifying(null);
          }}
          formId="verify-user-form"
          width="max-w-md"
          isConfirmDisabled={saving}
        >
          <form
            id="verify-user-form"
            onSubmit={handleVerify}
            className="w-full p-3"
          >
            <p>
              Verify {verifying.username} ({verifying.email}) without email
              confirmation?
            </p>
            <p> Existing verification links will be invalidated.</p>
          </form>
        </PopupModal>
      )}

      {deletingMany && canEdit && (
        <PopupModal
          isOpen={!!deletingMany}
          title="Delete selected users"
          confirmText={saving ? "Deleting..." : "Delete"}
          cancelText="Cancel"
          onClose={() => {
            if (!saving) setDeletingMany(null);
          }}
          formId="delete-users-form"
          width="max-w-md"
          isConfirmDisabled={saving}
          isDelete
        >
          <form
            id="delete-users-form"
            onSubmit={handleBulkDelete}
            className="w-full p-3  text-center text-red-500"
          >
            <p className="font-semibold text-red-500">
              Delete {deletingMany.length} selected{" "}
              {deletingMany.length === 1 ? "user" : "users"}?
            </p>
            <p className="text-sm text-gray-400">
              This action cannot be undone.
            </p>
            {admin && deletingMany.includes(admin.id) && (
              <p className="mt-2 text-yellow-300">Your account is included !</p>
            )}
          </form>
        </PopupModal>
      )}
    </div>
  );
}
