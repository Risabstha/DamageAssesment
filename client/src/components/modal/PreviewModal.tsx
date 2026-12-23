import { useEffect, useId, useRef } from "react";

export default function PreviewModal({
  src,
  onClose,
}: {
  src: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2.5rem)] w-[calc(100%-2.5rem)]
max-w-5xl overflow-hidden bg-white p-0 text-[#183c40]
shadow-2xl
backdrop:bg-black/40
backdrop:backdrop-blur-md"
    >
      <div className="overflow-auto bg-[#edf3f3] ">
        <img
          src={src}
          alt="Enlarged flood extent analysis preview"
          className="mx-auto max-h-[calc(100dvh-10rem)] w-full object-contain"
        />
      </div>
    </dialog>
  );
}
