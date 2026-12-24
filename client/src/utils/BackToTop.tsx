import { ArrowUpFromDot } from "lucide-react";
import { useEffect, useState } from "react";

/** Gradient back-to-top button — appears after 500px of scrolling. */
export default function BackToTop() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 200);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <button
      title="Move to top"
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-hidden={!show}
      tabIndex={show ? 0 : -1}
      className={`fixed bottom-4 right-4 z-[9999]
    flex h-10 w-10 items-center justify-center
    rounded-full
    border border-[#12776f]
    bg-[#103c47]
    text-white
    shadow-lg shadow-[#103c47]/30
    transition-all duration-300
    hover:-translate-y-1
    hover:bg-[#12776f]
    hover:shadow-xl hover:shadow-[#12776f]/30
    focus-visible:outline-2
    focus-visible:outline-offset-2
    focus-visible:outline-[#12776f]
    ${
      show
        ? "translate-y-0 opacity-100"
        : "pointer-events-none translate-y-4 opacity-0"
    }`}
    >
      <ArrowUpFromDot size={20} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
