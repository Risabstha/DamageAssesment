import Tooltip from "@mui/material/Tooltip";
import { Pencil, Trash2 } from "lucide-react";

export default function HistoryActions({
  name,
  disabled,
  onRename,
  onDelete,
}: {
  name: string;
  disabled: boolean;
  onRename: () => void;
  onDelete: () => void;
}) {
  const buttonClass =
    "flex h-8 w-8 items-center justify-center rounded-md cursor-pointer bg-[#e8e9e3] text-[#185e5a] transition-colors hover:bg-[#d6d7c9] focus-visible:outline-2 focus-visible:outline-[#12776f] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className=" flex gap-1.5">
      <Tooltip
        title="Rename"
        arrow
        placement="bottom"
        slotProps={{ popper: { sx: { zIndex: 10000 } } }}
      >
        <button
          type="button"
          className={buttonClass}
          aria-label={`Rename ${name}`}
          disabled={disabled}
          onClick={onRename}
        >
          <Pencil size={15} aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip
        title="Delete"
        arrow
        placement="bottom"
        slotProps={{ popper: { sx: { zIndex: 10000 } } }}
      >
        <button
          type="button"
          className={buttonClass}
          aria-label={`Delete ${name}`}
          disabled={disabled}
          onClick={onDelete}
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </Tooltip>
      
    </div>
  );
}
