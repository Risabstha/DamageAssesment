import { X } from "lucide-react";
import React, { useEffect } from "react";

type PopupModalProps = {
  isOpen: boolean;
  title?: string;
  children?: React.ReactNode;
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

const PopupModal: React.FC<PopupModalProps> = ({
  isOpen,
  title = "Add Item",
  children,
  confirmText,
  cancelText,
  width = "max-w-lg",
  onClose,
  formId,
  edit = false,
  isDelete = false,
  isLoading = false,
  isConfirmDisabled = false,
}) => {
  // Close on ESC and prevent body scroll when modal is open
  useEffect(() => {
    if (!isOpen) {
      // Re-enable scrolling when modal closes
      document.body.style.overflow = "";
      return;
    }

    // Disable scrolling when modal opens
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
      // Re-enable scrolling on cleanup
      document.body.style.overflow = "";
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[1000] h-screen  ">
      {/* Backdrop */}
      <div
        className="absolute inset-0 backdrop-blur-md opacity-100"
        aria-hidden="true"
        onClick={onClose}
      />

      {/* Dialog */}
      <div className="absolute inset-0  grid place-items-center p-4  ">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-modal-title"
          className={`w-full ${width} rounded-2xl bg-gray-900  shadow-[0_0_6px_1px_rgba(255,255,255,0.35)] ring-1 ring-[#0F1117] transform-gpu transition-all duration-200 animate-in fade-in slide-in-from-top-2 compact:max-h-[calc(100dvh-2rem)] compact:overflow-y-auto`}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-2 ">
            <h2
              id="add-modal-title"
              className="text-lg font-semibold text-[#F1F5F9]"
            >
              {title}
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="inline-flex items-center justify-center h-9 w-9 rounded-md text-[#F1F5F9] hover:text-[#F1F5F9] hover:bg-gray-700 focus:outline-none "
            >
              <X  size={22} />
            </button>
          </div>

          {/* Body */}
          <div
            className="px-2 py-1 text-md flex justify-center  text-[#F1F5F9] overflow-y-auto "
            style={{
              /* For Firefox */
              scrollbarWidth: "thin",
              scrollbarColor: "#4b5563 #1f2937",
            }}
          >
            {children ?? (
              <p className="text-[#F1F5F9] ">
                {children ? children : "content"}
              </p>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-5 px-5 py-2 ">
            {cancelText && (
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-md text-[#F1F5F9] bg-gray-700 hover:bg-gray-600 focus:outline-none "
              >
                {cancelText}
              </button>
            )}
            {confirmText && (
              <button
                type="submit"
                form={formId} //he form attribute on a button (e.g., form={formId}) allows the button to submit a specific form, even if the button is not inside that form element in the DOM.
                disabled={isConfirmDisabled}
                className={`h-9 px-4 rounded-md text-[#F1F5F9] ${
                  isConfirmDisabled
                    ? "bg-gray-700 cursor-not-allowed"
                    : edit
                      ? "bg-yellow-600 hover:bg-yellow-700 focus:ring-yellow-500/60"
                      : isDelete
                        ? "bg-red-600 hover:bg-red-700 focus:ring-red-500/60"
                        : "bg-green-600 hover:bg-green-700 focus:ring-green-500/60"
                }`}
              >
                {isLoading ? `${confirmText}ing...` : confirmText}
              </button>
            )}
          </div>
        </div>
      </div>
      {/* Delete Confirmation Modal */}
    </div>
  );
};

export default PopupModal;
