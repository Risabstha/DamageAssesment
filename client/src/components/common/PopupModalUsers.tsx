import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

type PopupModalProps = {
  isOpen: boolean;
  title?: string;
  children?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  width?: string;
  onClose: () => void;
  onConfirm?: () => void;
  formId?: string;
  edit?: boolean;
  add?: boolean;
  isDelete?: boolean;
  isConfirmDisabled?: boolean;
  isLoading?: boolean;
};

export default function PopupModalUsers({
  isOpen,
  title = "Add Item",
  children,
  confirmText,
  cancelText,
  width = "max-w-lg",
  onClose,
  onConfirm,
  formId,
  edit = false,
  isDelete = false,
  isLoading = false,
  isConfirmDisabled = false,
}: PopupModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const element = dialog.current;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    element?.showModal();
    cancelButton.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      element?.close();
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target !== event.currentTarget || isLoading) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom
        ) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (!isLoading) onClose();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!isLoading) onClose();
      }}
      className={`m-auto ${width} rounded-xl border border-[#dce5e8] bg-white p-0 text-[#172e3b] shadow-2xl backdrop:bg-[#172e3b]/60 compact:max-h-[calc(100dvh-2rem)] compact:w-[calc(100%-2rem)] compact:overflow-y-auto`}
    >
      <div className="flex items-center justify-between gap-4  px-5 py-4">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <button
          type="button"
          aria-label="Close"
          disabled={isLoading}
          onClick={onClose}
          className="cursor-pointer rounded-md p-1 text-[#60777b] hover:bg-[#f2f7f7] hover:text-[#172e3b] focus-visible:outline-2 focus-visible:outline-[#12776f] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div className="max-h-[60vh] overflow-y-auto px-5 py-5 text-sm leading-6 text-[#49656a]">
        {children}
      </div>
      <div className="flex justify-end gap-3 px-5 py-4">
        {cancelText && (
          <button
            type="button"
            ref={cancelButton}
            disabled={isLoading}
            onClick={onClose}
            className="cursor-pointer rounded-md bg-[#e8e9e3] px-4 py-2 text-sm font-semibold text-[#185e5a] hover:bg-[#d6d7c9] focus-visible:outline-2 focus-visible:outline-[#12776f] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cancelText}
          </button>
        )}
        {confirmText && (
          <button
            type={formId ? "submit" : "button"}
            form={formId}
            onClick={onConfirm}
            disabled={isConfirmDisabled || isLoading}
            className={`cursor-pointer rounded-md px-4 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
              isDelete
                ? "bg-red-700 hover:bg-red-800 focus-visible:outline-red-700"
                : edit
                  ? "bg-[#185e5a] hover:bg-[#103c47] focus-visible:outline-[#12776f]"
                  : "bg-[#12776f] hover:bg-[#0f5e55] focus-visible:outline-[#12776f]"
            }`}
          >
            {isLoading ? `${confirmText}...` : confirmText}
          </button>
        )}
      </div>
    </dialog>
  );
}
