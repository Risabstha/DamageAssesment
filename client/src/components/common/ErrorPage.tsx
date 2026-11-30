import { useEffect, useRef, useState } from "react";

// ─── Starfield Canvas ─────────────────────────────────────────────────────────

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
  speed: number;
  off: number;
}

interface NebulaBlob {
  x: number;
  y: number;
  r: number;
  h: number;
  a: number;
}

function StarCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    let raf: number;
    let stars: Star[] = [];
    let nebula: NebulaBlob[] = [];
    let W = 0,
      H = 0,
      t = 0;

    function resize() {
      W = canvas!.width = canvas!.offsetWidth;
      H = canvas!.height = canvas!.offsetHeight;
      stars = Array.from({ length: 280 }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 1.4 + 0.2,
        alpha: Math.random() * 0.7 + 0.3,
        speed: Math.random() * 0.008 + 0.002,
        off: Math.random() * Math.PI * 2,
      }));
      nebula = Array.from({ length: 5 }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 220 + 100,
        h: Math.random() * 40 + 200,
        a: Math.random() * 0.05 + 0.02,
      }));
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      nebula.forEach((n) => {
        const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
        g.addColorStop(0, `hsla(${n.h},70%,30%,${n.a})`);
        g.addColorStop(1, "transparent");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
      });
      stars.forEach((s) => {
        const tw = 0.5 + 0.5 * Math.sin(t * s.speed * 80 + s.off);
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(200,216,240,${s.alpha * tw})`;
        ctx.fill();
      });
      t += 0.016;
      raf = requestAnimationFrame(draw);
    }

    resize();
    draw();
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      className="absolute inset-0 w-full h-full"
      aria-hidden="true"
    />
  );
}

// ─── Orbit Rings ──────────────────────────────────────────────────────────────

function OrbitRings() {
  const rings = [
    { size: 420, color: "rgba(74,243,216,0.06)" },
    { size: 660, color: "rgba(74,243,216,0.05)" },
    { size: 900, color: "rgba(124,107,255,0.04)" },
  ];

  return (
    <>
      {rings.map(({ size, color }, i) => (
        <div
          key={i}
          className="absolute rounded-full pointer-events-none"
          style={{
            width: size,
            height: size,
            border: `1px solid ${color}`,
            top: "50%",
            left: "50%",
            transform: "translate(-50%,-50%)",
          }}
        />
      ))}
    </>
  );
}

// ─── CSS Astronaut ────────────────────────────────────────────────────────────

function Astronaut() {
  return (
    <div className="relative w-[120px] h-[140px] mb-8 animate-[float_5s_ease-in-out_infinite]">
      {/* Arms */}
      <div className="absolute top-[78px] left-[9px] w-[18px] h-[44px] bg-[#1e2640] rounded-[9px] border-2 border-[#3a4870] rotate-[18deg]" />
      <div className="absolute top-[78px] right-[9px] w-[18px] h-[44px] bg-[#1e2640] rounded-[9px] border-2 border-[#3a4870] -rotate-[18deg]" />

      {/* Helmet */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[70px] h-[70px] bg-[#1e2640] rounded-full border-[3px] border-[#3a4870] overflow-hidden">
        {/* Visor */}
        <div className="absolute top-[14px] left-[10px] w-[50px] h-[34px] rounded-[50%] opacity-85 bg-gradient-to-br from-[#7c6bff] to-[#4af3d8]">
          {/* Visor shine */}
          <div className="absolute top-[6px] left-[8px] w-[14px] h-[8px] bg-white/35 rounded-full -rotate-[20deg]" />
        </div>
      </div>

      {/* Helmet ring */}
      <div className="absolute top-[63px] left-1/2 -translate-x-1/2 w-[60px] h-[12px] bg-[#2a3458] rounded border-2 border-[#3a4870]" />

      {/* Torso */}
      <div className="absolute top-[72px] left-1/2 -translate-x-1/2 w-[58px] h-[52px] bg-[#1e2640] rounded-[10px] border-2 border-[#3a4870]">
        {/* Badge */}
        <div className="absolute top-[10px] left-1/2 -translate-x-1/2 w-[22px] h-[16px] bg-[#7c6bff] rounded opacity-60" />
      </div>

      {/* Legs */}
      <div className="absolute bottom-0 left-[20px] w-[22px] h-[30px] bg-[#1e2640] rounded-t border-2 border-[#3a4870] rounded-b-[10px]" />
      <div className="absolute bottom-0 right-[20px] w-[22px] h-[30px] bg-[#1e2640] rounded-t border-2 border-[#3a4870] rounded-b-[10px]" />

     
    </div>
  );
}

// ─── Glitch 404 ───────────────────────────────────────────────────────────────

function FourOhFour() {
  const [glitch, setGlitch] = useState(false);

  useEffect(() => {
    const id = setInterval(() => {
      setGlitch(true);
      setTimeout(() => setGlitch(false), 400);
    }, 3800);
    return () => clearInterval(id);
  }, []);

  const layerBase =
    "absolute inset-0 font-mono font-bold leading-none tracking-tighter select-none";
  const textStyle =
    "font-mono font-bold leading-none tracking-tighter select-none text-transparent";

  return (
    <div
      className={`relative ${textStyle}`}
      style={{
        fontSize: "clamp(5rem,17vw,10rem)",
        WebkitTextStroke: "2px #4af3d8",
      }}
    >
      404
      {glitch && (
        <>
          <span
            className={`${layerBase} text-transparent`}
            style={{
              fontSize: "clamp(5rem,17vw,10rem)",
              WebkitTextStroke: "2px #7c6bff",
              transform: "translate(4px,0)",
              clipPath: "polygon(0 20%,100% 20%,100% 40%,0 40%)",
              opacity: 0.85,
            }}
          >
            404
          </span>
          <span
            className={`${layerBase} text-transparent`}
            style={{
              fontSize: "clamp(5rem,17vw,10rem)",
              WebkitTextStroke: "2px #ff6b8a",
              transform: "translate(-4px,0)",
              clipPath: "polygon(0 55%,100% 55%,100% 75%,0 75%)",
              opacity: 0.85,
            }}
          >
            404
          </span>
        </>
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────
interface ErrorPageProps {
  app:string;
}
export default function ErrorPage({ app = "" }: ErrorPageProps) {
  return (
    <>
      {/* Custom keyframes — add these to your tailwind.config.js instead */}
      <style>{`
        @keyframes float {
          0%, 100% { transform: translateY(0) rotate(-3deg); }
          50%       { transform: translateY(-22px) rotate(3deg); }
        }
        @keyframes cord {
          0%, 100% { transform: rotate(8deg) skewX(2deg); }
          50%       { transform: rotate(-8deg) skewX(-2deg); }
        }
        @keyframes fadein {
          from { opacity: 0; transform: translateY(14px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .animate-fadein-1 { animation: fadein 0.7s 0.0s ease both; }
        .animate-fadein-2 { animation: fadein 0.7s 0.2s ease both; }
        .animate-fadein-3 { animation: fadein 0.7s 0.35s ease both; }
        .animate-fadein-4 { animation: fadein 0.7s 0.5s ease both; }
        .animate-fadein-5 { animation: fadein 0.7s 0.65s ease both; }
      `}</style>

      <div className="relative w-full min-h-screen bg-[#050810] overflow-hidden font-sans">

        {/* Starfield */}
        <StarCanvas />

        {/* Orbit rings */}
        <OrbitRings />

        {/* Scan-line overlay */}
        <div
          className="absolute inset-0 pointer-events-none z-[1]"
          style={{
            backgroundImage:
              "repeating-linear-gradient(0deg,transparent,transparent 2px,rgba(0,0,0,0.03) 2px,rgba(0,0,0,0.03) 4px)",
          }}
        />

        {/* Corner coords */}
        <p className="absolute top-4 left-4 font-mono text-[0.6rem] text-[rgba(84,98,128,0.55)] z-10 pointer-events-none">
          LAT: 404.00°N / LON: 000.00°W
        </p>
        <p className="absolute bottom-4 right-4 font-mono text-[0.6rem] text-[rgba(84,98,128,0.55)] z-10 pointer-events-none">
          SIGNAL LOST — ERR_NOT_FOUND
        </p>

        {/* Main content */}
        <div className="relative z-10 flex flex-col items-center justify-center min-h-screen px-6 py-16">

          <div className="animate-fadein-1">
            <Astronaut />
          </div>

          <div className="animate-fadein-2">
            <FourOhFour />
          </div>

          <h1 className="animate-fadein-3 mt-5 mb-2 text-white font-bold text-center tracking-wide"
            style={{ fontSize: "clamp(1.1rem,3vw,1.5rem)" }}>
            You're drifting in deep space
          </h1>

          <p className="animate-fadein-4 text-[#546280] text-center max-w-[34ch] leading-relaxed"
            style={{ fontSize: "clamp(0.85rem,2vw,1rem)" }}>
            The page you're looking for floated away  or maybe it never existed
            in this galaxy.
          </p>

          <div className="animate-fadein-5 flex flex-wrap gap-3 justify-center mt-8">
            <a
              href={`/${app}`}
              className="inline-flex items-center gap-2 px-7 py-3 rounded bg-[#4af3d8] text-[#05080f] font-bold text-sm uppercase tracking-widest transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_0_32px_rgba(74,243,216,0.55)] active:scale-95"
            >
               Back to Earth
            </a>
      
          </div>

        </div>
      </div>
    </>
  );
}