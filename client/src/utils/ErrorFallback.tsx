import { useEffect, useState } from "react";

interface ErrorFallbackProps {
  error: unknown;
  resetErrorBoundary: () => void;
}

function GlitchText({ text }: { text: string }) {
  const [glitch, setGlitch] = useState(false);

  useEffect(() => {
    const id = setInterval(() => {
      setGlitch(true);
      setTimeout(() => setGlitch(false), 350);
    }, 4000);
    return () => clearInterval(id);
  }, []);

  return (
    <>
      <style>{`
        @keyframes float-err {
          0%, 100% { transform: translateY(0) rotate(-2deg); }
          50%       { transform: translateY(-14px) rotate(2deg); }
        }
        @keyframes fadein-err {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes pulse-ring {
          0%   { transform: scale(0.95); opacity: 0.6; }
          70%  { transform: scale(1.08); opacity: 0; }
          100% { transform: scale(0.95); opacity: 0; }
        }
        .err-fadein-1 { animation: fadein-err 0.6s 0.0s ease both; }
        .err-fadein-2 { animation: fadein-err 0.6s 0.15s ease both; }
        .err-fadein-3 { animation: fadein-err 0.6s 0.28s ease both; }
        .err-fadein-4 { animation: fadein-err 0.6s 0.40s ease both; }
        .err-fadein-5 { animation: fadein-err 0.6s 0.52s ease both; }
      `}</style>

      <div
        className="relative font-mono font-bold leading-none select-none text-transparent"
        style={{
          fontSize: "clamp(4.5rem,14vw,8rem)",
          WebkitTextStroke: "2px #f87171",
          letterSpacing: "-0.03em",
        }}
      >
        {text}
        {glitch && (
          <>
            <span
              className="absolute inset-0 font-mono font-bold leading-none text-transparent"
              style={{
                fontSize: "inherit",
                WebkitTextStroke: "2px #fb923c",
                transform: "translate(4px, 0)",
                clipPath: "polygon(0 18%, 100% 18%, 100% 38%, 0 38%)",
                opacity: 0.85,
              }}
            >
              {text}
            </span>
            <span
              className="absolute inset-0 font-mono font-bold leading-none text-transparent"
              style={{
                fontSize: "inherit",
                WebkitTextStroke: "2px #c084fc",
                transform: "translate(-4px, 0)",
                clipPath: "polygon(0 58%, 100% 58%, 100% 76%, 0 76%)",
                opacity: 0.85,
              }}
            >
              {text}
            </span>
          </>
        )}
      </div>
    </>
  );
}

function WarningIcon() {
  return (
    <div className="relative flex items-center justify-center w-20 h-20 animate-[float-err_5s_ease-in-out_infinite]">
      {/* Pulse rings */}
      <div
        className="absolute inset-0 rounded-full border border-red-500/40"
        style={{ animation: "pulse-ring 2.5s ease-out infinite" }}
      />
      <div
        className="absolute inset-0 rounded-full border border-red-500/25"
        style={{ animation: "pulse-ring 2.5s 0.6s ease-out infinite" }}
      />

      {/* Icon circle */}
      <div className="relative z-10 flex items-center justify-center w-20 h-20 rounded-full bg-red-950/60 border border-red-500/40">
        {/* Warning triangle SVG */}
        <svg
          width="36"
          height="36"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#f87171"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      </div>
    </div>
  );
}

export default function ErrorFallback({
  // error,
  resetErrorBoundary,
}: ErrorFallbackProps) {
  // const message = error instanceof Error ? error.message : String(error);

  return (
    <div className="relative w-full min-h-screen bg-[#050810] overflow-hidden font-sans flex items-center justify-center px-6 py-16">
      {/* Subtle radial glow behind content */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full pointer-events-none"
        style={{
          background:
            "radial-gradient(circle, rgba(239,68,68,0.07) 0%, transparent 70%)",
        }}
      />

      {/* Scan-line overlay */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg,transparent,transparent 2px,rgba(0,0,0,0.03) 2px,rgba(0,0,0,0.03) 4px)",
        }}
      />

      {/* Corner label */}
      <p className="absolute top-4 left-4 font-mono text-[0.6rem] text-[rgba(84,98,128,0.5)] pointer-events-none">
        STATUS: RUNTIME_ERROR
      </p>
      <p className="absolute bottom-4 right-4 font-mono text-[0.6rem] text-[rgba(84,98,128,0.5)] pointer-events-none">
        ERR_BOUNDARY_CAUGHT
      </p>

      {/* Main card */}
      <div className="relative z-10 flex flex-col items-center text-center max-w-lg w-full">
        <div className="err-fadein-1">
          <WarningIcon />
        </div>

        <div className="mt-6 err-fadein-2">
          <GlitchText text="ERROR" />
        </div>

        <h1
          className="err-fadein-3 mt-4 font-bold text-white tracking-wide"
          style={{ fontSize: "clamp(1rem,3vw,1.35rem)" }}
        >
          Oops! Something went wrong.
        </h1>

        {/* Error message pill */}
        {/* <div className="err-fadein-4 mt-4 px-4 py-2.5 rounded border border-red-900/60 bg-red-950/30 max-w-sm w-full">
          <p className="font-mono text-sm text-red-400 break-words leading-relaxed">
            {message}
          </p>
        </div> */}

        {/* Action buttons */}
        <div className="err-fadein-5 flex flex-wrap gap-3 justify-center mt-8">
          <button
            onClick={() => {
              resetErrorBoundary();
              window.location.reload();
            }}
            className="inline-flex items-center gap-2 px-7 py-3 rounded bg-red-500 text-white font-bold text-sm uppercase tracking-widest transition-all duration-150 hover:-translate-y-0.5 hover:bg-red-400 hover:shadow-[0_0_28px_rgba(239,68,68,0.45)] active:scale-95"
          >
            {/* Refresh icon */}
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
            Try Again
          </button>

          <a
            href="/"
            className="inline-flex items-center gap-2 px-7 py-3 rounded bg-transparent text-[#c8d8f0] font-bold text-sm uppercase tracking-widest border border-[#546280] transition-all duration-150 hover:-translate-y-0.5 hover:border-red-500/60 hover:text-red-400 active:scale-95"
          >
            Back to Home
          </a>
        </div>
      </div>
    </div>
  );
}
