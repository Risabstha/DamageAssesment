import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { ChevronRight, History, Loader2 } from "lucide-react";
import Tooltip from "@mui/material/Tooltip";
import type { FloodHistory, FloodHistoryItem } from "../../api/FloodExtent/FloodExtent";
import Button from "../common/Button";
import HistoryActions from "../common/HistoryActions";
import RenameActions from "../common/RenameActions";

type Props = {
  visible: boolean;
  history: FloodHistory | null;
  selectedId: string | null;
  busy: boolean;
  historyBusy: boolean;
  historyError: string;
  onPageChange: (page: number) => void;
  onOpen: (id: string) => void;
  onRename: (report: FloodHistoryItem, name: string) => Promise<boolean>;
  onDelete: (id: string) => void;
};

export default function FloodExtentHistory({
  visible,
  history,
  selectedId,
  busy,
  historyBusy,
  historyError,
  onPageChange,
  onOpen,
  onRename,
  onDelete,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [renameError, setRenameError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const disabled = busy || historyBusy;

  useEffect(() => {
    if (editingId && visible) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingId, visible]);

  async function saveName(event: SubmitEvent<HTMLFormElement>, report: FloodHistoryItem) {
    event.preventDefault();
    if (disabled) return;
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
    if (await onRename(report, name)) setEditingId(null);
  }

  function cancelRename() {
    setEditingId(null);
    setRenameError("");
  }

  return (
    <section
      id="flood-history-section"
      hidden={!visible}
      className="space-y-3 mt-8 border-b border-[#dce5e8] pb-5"
      aria-labelledby="flood-history-heading"
    >
      <h3 id="flood-history-heading" className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]">
        <History size={14} aria-hidden="true" className="text-[#12776f]" />
        Flood history
      </h3>
      {historyBusy && (
        <p role="status" className="flex items-center gap-2 text-xs text-[#60777b]">
          <Loader2 size={14} aria-hidden="true" className="animate-spin" />
          Loading flood history…
        </p>
      )}
      {historyError && (
        <div className="space-y-2">
          <p role="alert" className="rounded-md border-l-4 border-[#a33432] bg-[#fff1ef] px-3 py-2 text-xs leading-5 text-[#a33432]">
            {historyError}
          </p>
          <Button variant="secondary" size="small" disabled={disabled || editingId !== null} onClick={() => onPageChange(history?.page ?? 1)}>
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
              <li
                key={report.id}
                className={`rounded-lg border p-3 flex justify-between items-center ${
                  selectedId === report.id ? "border-[#12776f] bg-[#edf3f3]" : "border-[#dce5e8] bg-white"
                }`}
              >
                {editingId === report.id ? (
                  <form
                    onSubmit={(event) => void saveName(event, report)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && !disabled) {
                        event.stopPropagation();
                        cancelRename();
                      }
                    }}
                    className="min-w-0 flex-1"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        ref={inputRef}
                        aria-label={`Report name for ${report.name}`}
                        aria-invalid={Boolean(renameError)}
                        value={draftName}
                        onChange={(event) => {
                          setDraftName(event.target.value);
                          setRenameError("");
                        }}
                        disabled={disabled}
                        className="min-w-0 flex-1 rounded-md border border-[#cbd5cc] px-2 py-1.5 text-sm text-[#183c40] focus:border-[#12776f] focus:outline-none focus:ring-2 focus:ring-[#12776f]/20 disabled:opacity-50"
                      />
                      <RenameActions name={report.name} disabled={disabled} onCancel={cancelRename} />
                    </div>
                    {renameError && <p role="alert" className="mt-2 text-xs text-[#a33432]">{renameError}</p>}
                  </form>
                ) : (
                  <>
                    <Tooltip title="View Result" arrow placement="bottom" slotProps={{ popper: { sx: { zIndex: 10000 } } }}>
                      <button
                        type="button"
                        disabled={disabled || editingId !== null}
                        onClick={() => onOpen(report.id)}
                        aria-current={selectedId === report.id ? "true" : undefined}
                        aria-label={`${report.name}, ${report.spectral_indices}, created ${report.created_at} UTC`}
                        className="group flex w-full items-center max-w-66 cursor-pointer justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-[#12776f]">{report.name}</span>
                          <span className="mt-0.5 block text-xs font-normal text-[#60777b]">{report.spectral_indices}</span>
                        </span>
                        <ChevronRight size={16} aria-hidden="true" className={`shrink-0 transition-colors ${selectedId === report.id ? "text-[#12776f]" : "text-[#60777b] group-hover:text-[#12776f]"}`} />
                      </button>
                    </Tooltip>
                    <HistoryActions
                      name={report.name}
                      disabled={disabled || editingId !== null}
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
          {history.totalPages > 0 && (
            <nav aria-label="Flood history pages" className="flex items-center justify-between gap-2 text-xs">
              <Button variant="secondary" size="small" disabled={disabled || editingId !== null || history.page <= 1} onClick={() => onPageChange(history.page - 1)} className="cursor-pointer">
                Previous
              </Button>
              <span aria-live="polite" className="text-[#60777b]">Page {history.page} of {history.totalPages}</span>
              <Button variant="secondary" size="small" disabled={disabled || editingId !== null || history.page >= history.totalPages} onClick={() => onPageChange(history.page + 1)} className="cursor-pointer">
                Next
              </Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
