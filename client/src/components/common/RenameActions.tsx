import Tooltip from "@mui/material/Tooltip";
import { Check, X } from "lucide-react";

export default function RenameActions({
  name,
  disabled,
  onCancel,
}: {
  name: string;
  disabled: boolean;  onCancel: () => void;
}) {
  const buttonClass =
    "flex h-8 w-8 items-center justify-center rounded-md cursor-pointer bg-[#e8e9e3] text-[#185e5a] transition-colors hover:bg-[#d6d7c9] focus-visible:outline-2 focus-visible:outline-[#12776f] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className=" flex gap-1.5">

      <Tooltip
        title="Save"
        arrow
        placement="bottom"
        slotProps={{ popper: { sx: { zIndex: 10000 } } }}
      >
        <button
          type="submit"
          className={buttonClass}
          aria-label={`Save ${name}`}
          disabled={disabled}
        >
          <Check size={15} aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip
        title="Cancel"
        arrow
        placement="bottom"
        slotProps={{ popper: { sx: { zIndex: 10000 } } }}
      >
        <button
          type="button"
          className={buttonClass}
          aria-label={`Cancel ${name}`}
          disabled={disabled}
          onClick={onCancel}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  );
}
