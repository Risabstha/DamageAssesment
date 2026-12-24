import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";
import {  ChevronRight, History} from "lucide-react";
import type { Report } from "../../types/watershed";
import Button from "../common/Button";
import HistoryActions from "../common/HistoryActions";
import AuthModal from "../../Auth/AuthModal";
import type { User } from "../../api/Auth/UserAuthApi";
import Tooltip from "@mui/material/Tooltip";
import RenameActions from "../common/RenameActions";

//----------------------------------------------------
// SavedReports Component = Displays a list of saved (History) watershed reports with pagination and user authentication options.
//----------------------------------------------------

type Props = {
  user: string | null;
  reports: Report[];
  page: number;
  totalPages: number;
  busy: boolean;
  onPageChange: (page: number) => void;
  onAuthenticated: (user: User) => void;
  onLogout: () => void;
  onOpen: (id: string) => void;
  onRename: (report: Report, name: string) => Promise<string | null>;
  onDelete: (id: string) => void;
};

export default function SavedReports({
  user,
  reports,
  page,
  totalPages,
  busy,
  onPageChange,
  onAuthenticated,
  onOpen,
  onRename,
  onDelete,
}: Props) {
  const [authView, setAuthView] = useState<"login" | "register" | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [renameError, setRenameError] = useState("");
  const editInput = useRef<HTMLInputElement>(null);
  const renameErrorId = useId();

  useEffect(() => {
    if (editingId) {
      editInput.current?.focus();
      editInput.current?.select();
    }
  }, [editingId]);

  async function saveName(event: SubmitEvent<HTMLFormElement>, report: Report) {
    event.preventDefault();
    if (busy) return;
    const name = draftName.trim();
    if (name.length < 4 || name.length > 48) {
      setRenameError("Report name must be between 4 and 48 characters.");
      return;
    }
    if (name === report.name.trim()) {
      setRenameError("Report name cannot be the same as the existing name.");
      return;
    }
    setRenameError("");
    const error = await onRename(report, name);
    if (error === null) setEditingId(null);
    else setRenameError(error);
  }

  function cancelRename() {
    setEditingId(null);
    setRenameError("");
  }

  return (
    <section className="space-y-3 px-5 py-5 print:hidden">
      <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]">
        <History size={14} aria-hidden="true" className="text-[#12776f]" />
        History
      </h2>
      {user ? (
        <>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#f2f7f7] px-3 py-2 text-xs leading-5 text-[#60777b]">
            <p className="min-w-0 break-words">
              Signed in as <strong>{user}</strong>
            </p>
            {/* <Button
              variant="primary"
              size="small"
              disabled={busy}
              onClick={onLogout}
            >
              Sign out
            </Button> */}
          </div>

          {reports.length ? (
            <ul className="space-y-2">
              {reports.map((report) => (
                <li
                  key={report.id}
                  className="rounded-lg border border-[#dce5e8] bg-white p-3  flex  justify-between items-center"
                >
                  {editingId === report.id ? (
                    <form
                      onSubmit={(event) => void saveName(event, report)}
                      className="min-w-0 flex-1 my-0.5"
                      onKeyDown={(event) => {
                        if (event.key === "Escape" && !busy) {
                          event.stopPropagation();
                          cancelRename();
                        }
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          ref={editInput}
                          aria-label={`Report name for ${report.name}`}
                          aria-invalid={Boolean(renameError)}
                          aria-describedby={renameError ? renameErrorId : undefined}
                          value={draftName}
                          onChange={(event) => {
                            setDraftName(event.target.value);
                            setRenameError("");
                          }}
                          disabled={busy}
                          className="min-w-0 flex-1 rounded-md border border-[#cbd5cc] px-2 py-1.5 text-sm text-[#183c40] focus:border-[#12776f] focus:outline-none focus:ring-2 focus:ring-[#12776f]/20 disabled:opacity-50"
                        />
                      {/* <button
                        type="submit"
                        aria-label="Save report name"
                        title="Save"
                        disabled={busy}
                        className="flex h-8 w-8 items-center justify-center rounded-md cursor-pointer bg-[#e8e9e3] text-[#185e5a] transition-colors hover:bg-[#d6d7c9] focus-visible:outline-2 focus-visible:outline-[#12776f] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Check size={18} aria-hidden="true" />
                      </button> */}
                        <RenameActions
                          name={report.name}
                          disabled={busy}
                          onCancel={cancelRename}
                        />
                      {/* <button
                        type="button"
                        aria-label="Cancel renaming"
                        title="Cancel"
                        disabled={busy}
                        onClick={() => setEditingId(null)}
                        className="flex h-8 w-8 items-center justify-center rounded-md cursor-pointer bg-[#e8e9e3] text-[#185e5a] transition-colors hover:bg-[#d6d7c9] focus-visible:outline-2 focus-visible:outline-[#12776f] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <X size={18} aria-hidden="true" />
                      </button> */}
                      </div>
                      {renameError && (
                        <p id={renameErrorId} role="alert" className="mt-2 text-xs text-[#a33432]">
                          {renameError}
                        </p>
                      )}
                    </form>
                  ) : (
                    <>
                      <Tooltip
                        title="View Result"
                        arrow
                        placement="bottom"
                        slotProps={{ popper: { sx: { zIndex: 10000 } } }}
                      >
                        <button
                          type="submit"
                          disabled={busy || editingId !== null}
                          onClick={() => onOpen(report.id)}
                          className="group flex w-full items-center  justify-between gap-2  max-w-65 text-left disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-[#12776f]">
                              {report.name}
                            </span>
                            <span className="mt-0.5 block text-xs text-[#60777b]">
                              {report.area_km2} km²
                            </span>
                          </span>
                          <ChevronRight
                            size={16}
                            aria-hidden="true"
                            className="shrink-0 text-[#60777b] group-hover:text-[#12776f]"
                          />
                        </button>
                      </Tooltip>
                      <HistoryActions
                        name={report.name}
                        disabled={busy || editingId !== null}
                        onRename={() => {
                          setDraftName(report.name);
                          setRenameError("");
                          setEditingId(report.id);
                        }}
                        onDelete={() => onDelete(report.id)}
                      />
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed border-[#dce5e8] p-4 text-center text-xs text-[#60777b]">
              No history yet.
            </p>
          )}
          {totalPages > 0 && (
            <nav
              aria-label="Report history pages"
              className="flex items-center justify-between gap-2 text-xs text-[#60777b]"
            >
              <Button
                variant="secondary"
                size="small"
                disabled={busy || editingId !== null || page <= 1}
                onClick={() => onPageChange(page - 1)}
                className="cursor-pointer"
              >
                Previous
              </Button>
              <span aria-live="polite">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="secondary"
                size="small"
                disabled={busy || editingId !== null || page >= totalPages}
                onClick={() => onPageChange(page + 1)}
                className="cursor-pointer"
              >
                Next
              </Button>
            </nav>
          )}
        </>
      ) : (
        <>
          <p className="rounded-lg border border-dashed border-[#dce5e8] p-4 text-center text-xs text-[#60777b]">
            Sign in to save reports.
          </p>
          <div className="flex items-center justify-between gap-2 [&_button]:flex-1">
            <Button disabled={busy} onClick={() => setAuthView("login")}>
              Sign in
            </Button>
            <Button disabled={busy} onClick={() => setAuthView("register")}>
              Create account
            </Button>
          </div>
        </>
      )}
      {/*
        1. authView starts as null, so the popup isn’t rendered.
        2. Clicking Sign in calls setAuthView("login").
        3. React re-renders, and authView && <AuthModal ... /> displays the modal with initialView="login".
        4. Inside AuthModal, showModal() opens the HTML dialog.
      */}
      {authView && (
        <AuthModal
          initialView={authView}
          onAuthenticated={onAuthenticated}
          onClose={() => setAuthView(null)}
        />
      )}
    </section>
  );
}
