import type { AnalysisError, Results } from "../../types/watershed";
import { ChartNoAxesCombined } from "lucide-react";
import Button from "../common/Button";

type Props = {
  results: Results;
  user: string | null;
  reportId: string | null;
  busy: boolean;
  onSave: () => void;
  onClick: () => void;
  onPreview: () => void;
  preview?: boolean;
};

function displayValue(value: number | AnalysisError) {
  return typeof value === "number" ? value.toLocaleString() : "Unavailable";
}

function donutSegment(start: number, end: number) {
  const point = (radius: number, fraction: number) => {
    const angle = fraction * 2 * Math.PI - Math.PI / 2;
    return `${22 + radius * Math.cos(angle)} ${22 + radius * Math.sin(angle)}`;
  };
  const largeArc = end - start > 0.5 ? 1 : 0;
  return `M ${point(19.5, start)} A 19.5 19.5 0 ${largeArc} 1 ${point(19.5, end)} L ${point(8.5, end)} A 8.5 8.5 0 ${largeArc} 0 ${point(8.5, start)} Z`;
}

function LulcChart({
  items,
}: {
  items: Exclude<Results["lulc"], AnalysisError>;
}) {
  if (
    items.some(
      (item) => !Number.isFinite(item.percentage) || item.percentage < 0,
    )
  ) {
    return (
      <p role="alert" className="px-4 text-center text-[.8rem] text-[#a33432]">
        Chart unavailable: invalid land cover percentages.
      </p>
    );
  }
  const total = items.reduce((sum, item) => sum + item.percentage, 0);
  if (total <= 0) {
    return (
      <p role="alert" className="px-4 text-center text-[.8rem] text-[#a33432]">
        Chart unavailable: land cover percentages are zero.
      </p>
    );
  }
  const visible = items.filter((item) => item.percentage > 0);
  let offset = 0;
  return (
    <svg
      className="h-44 w-44"
      viewBox="0 0 44 44"
      role="img"
      aria-label="Land use and land cover distribution"
    >
      <title>Land use and land cover distribution</title>
      {visible.length === 1 ? (
        <circle
          cx="22"
          cy="22"
          r="14"
          fill="none"
          stroke={visible[0].color}
          strokeWidth="11"
        >
          <title>
            {visible[0].class_name}: {visible[0].percentage}%
          </title>
        </circle>
      ) : (
        visible.map((item, index) => {
          const start = offset;
          offset =
            index === visible.length - 1 ? 1 : offset + item.percentage / total;
          return (
            <path
              key={item.class_name}
              d={donutSegment(start, offset)}
              fill={item.color}
            >
              <title>
                {item.class_name}: {item.percentage}%
              </title>
            </path>
          );
        })
      )}
      <text
        x="22"
        y="21"
        textAnchor="middle"
        dominantBaseline="middle"
        className="fill-[#103c47] text-[3px] font-bold"
      >
        LULC
      </text>
      <text
        x="22"
        y="25"
        textAnchor="middle"
        dominantBaseline="middle"
        className="fill-[#71858b] text-[1.7px]"
      >
        {items.length} classes
      </text>
    </svg>
  );
}

export default function ResultSummary({
  results,
  user,
  reportId,
  busy,
  onSave,
  onPreview,
  onClick,
  preview = false,
}: Props) {
  return (
    <section className="px-5 pt-3 pb-5 [&_h2]:mb-3 [&_h2]:text-xs [&_h2]:font-bold [&_h2]:tracking-[0.08em] [&_h2]:text-[#60777b] [&_h2]:uppercase">
      <div className="flex items-center justify-between gap-3 ">
        <h3
          id="flood-result-heading"
          tabIndex={-1}
          className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]"
        >
          <ChartNoAxesCombined
            size={14}
            aria-hidden="true"
            className="text-[#12776f]"
          />
          Current result
        </h3>
        <Button
          variant="secondary"
          size="small"
          disabled={busy}
          onClick={onClick}
        >
          Clear
        </Button>
      </div>

      <div className="my-4 rounded-md border-l-4 border-[#12776f] bg-[#f2f7f7] px-3 py-2 text-xs leading-5 text-[#183c40]">
        <p className="mb-2 text-[.8rem] font-bold text-[#103c47]">
          Note : Data Sources
        </p>
        <ul className=" ml-5 list-disc text-[.8rem] text-black">
          {/* <li>Base map: Google, OpenStreetMap (OSM), Microsoft, and Meta.</li> */}
          <li>
            <span className="font-semibold text-[#103c47]">
              Building footprints:
            </span>{" "}
            Google, OSM, Microsoft
          </li>
          <li>
            <span className="font-semibold text-[#103c47]">Population:</span>{" "}
            Meta
          </li>
          {/* <li><span className="font-semibold text-[#103c47]">Data provider:</span> Antarikchya Pratisthan Nepal (APN).</li> */}
        </ul>
      </div>
      {!preview && (
        <Button
          className="mb-4 padding flex justify-self-end"
          variant="secondary"
          size="small"
          disabled={busy}
          onClick={onPreview}
        >
          Preview / print
        </Button>
      )}
      {!preview && !user && (
        <p className="mb-4 text-[.8rem] text-[#60777d]">
          Sign in to preview or print reports.
        </p>
      )}
      {!preview && user && !reportId && (
        <Button
          variant="secondary"
          size="small"
          disabled={busy}
          onClick={onSave}
        >
          Save report (reruns analysis)
        </Button>
      )}
      <div className="mb-7 grid grid-cols-2 gap-2 border-b border-[#dce5e8] pb-7 [&_div]:rounded-lg [&_div]:border [&_div]:border-[#dce5e8] [&_div]:bg-[#f2f7f7] [&_div]:px-3 [&_div]:py-2.5 [&_span]:mt-1 [&_span]:block [&_span]:text-xs [&_span]:text-[#60777b] [&_strong]:block [&_strong]:text-sm [&_strong]:text-[#183c40]">
        <div>
          <strong>{results.area_km2.toLocaleString()}</strong>
          <span>Area (km²)</span>
        </div>
        <div>
          <strong>
            {displayValue(
              "error" in results.population
                ? results.population
                : results.population.total,
            )}
          </strong>
          <span>Population</span>
        </div>
        <div>
          <strong>
            {displayValue(
              "error" in results.buildings
                ? results.buildings
                : results.buildings.total,
            )}
          </strong>
          <span>Buildings</span>
        </div>
        <div>
          <strong>
            {displayValue(
              "error" in results.wards
                ? results.wards
                : results.wards.ward_count,
            )}
          </strong>
          <span>Wards</span>
        </div>
      </div>
      <h2 className="mt-[22px]">Land use / land cover</h2>
      {"error" in results.lulc ? (
        <p className="mt-2 mb-3 rounded-[6px]  bg-[#fff1ef] p-[10px] text-[.87rem] leading-[1.5] text-[#a33432] [overflow-wrap:anywhere]">
          {results.lulc.error}
        </p>
      ) : results.lulc.length ? (
        <div className="mt-4 mb-7 overflow-hidden rounded-xl border border-[#dce5e8] bg-white shadow-sm print:overflow-visible">
          <div className="flex flex-col items-center border-b border-[#e5edef] bg-[#f7fafb] py-3">
            <LulcChart items={results.lulc} />
            <span className="mt-1 text-[.68rem] font-semibold tracking-[.12em] text-[#71858b] uppercase">
              Share of mapped area
            </span>
          </div>
          <div className="divide-y divide-[#e5edef] px-4">
            {results.lulc.map((item) => (
              <div
                className="flex items-center justify-between gap-3 py-3"
                key={item.class_name}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <i
                    aria-hidden="true"
                    className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white shadow-sm"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="min-w-0 text-[.8rem] font-medium text-[#263b40] [overflow-wrap:anywhere]">
                    {item.class_name}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <strong className="block text-[.8rem] text-[#263b40]">
                    {item.percentage}%
                  </strong>
                  <span className="block text-[.7rem] text-[#71858b]">
                    {item.area_km2} km²
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="mt-2 mb-3 text-[.87rem] leading-[1.5]">
          No land cover data for this area.
        </p>
      )}

      <h2 className="mt-[22px] border-t pt-7 border-[#e5edef]">
        Buildings by type
      </h2>
      {"error" in results.buildings ? (
        <p className="mt-2 mb-3 rounded-[6px] bg-[#fff1ef] p-[10px] text-[.87rem] leading-[1.5] text-[#a33432] [overflow-wrap:anywhere]">
          {results.buildings.error}
        </p>
      ) : (
        <div className="mt-4 overflow-hidden rounded-xl border mb-7 border-[#dce5e8] bg-white shadow-sm print:overflow-visible">
          <table className="w-full border-collapse text-left text-[.8rem]">
            <thead className="bg-[#f7fafb] text-[.68rem] font-semibold tracking-[.12em] text-[#71858b] uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Building type
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Count
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e5edef]">
              {results.buildings.by_type.map((item) => (
                <tr key={item.type}>
                  <th
                    scope="row"
                    className="px-4 py-3 text-left font-medium text-[#263b40] [overflow-wrap:anywhere]"
                  >
                    {item.type}
                  </th>
                  <td className="px-4 py-3 text-right font-semibold text-[#263b40]">
                    {item.count.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2 className="mt-[22px] border-t pt-7 border-[#e5edef]">
        Administrative units
      </h2>
      {"error" in results.wards ? (
        <p className="mt-2 mb-3 rounded-[6px] bg-[#fff1ef] p-[10px] text-[.87rem] leading-[1.5] text-[#a33432] [overflow-wrap:anywhere]">
          {results.wards.error}
        </p>
      ) : (
        <>
          <p className="mt-2 mb-3 text-[.87rem] leading-[1.5]">
            {results.wards.district_count} districts ·{" "}
            {results.wards.municipalities.length} municipalities
          </p>
          <div
            className={`${preview ? "overflow-visible" : "overflow-hidden"} rounded-xl border border-[#dce5e8] bg-white shadow-sm print:overflow-visible`}
          >
            <div
              role="region"
              aria-label="Administrative wards"
              tabIndex={0}
              className={
                preview
                  ? "grid auto-rows-auto print:block"
                  : "grid max-h-96 auto-rows-[6rem] overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#103c47] print:block print:max-h-none print:auto-rows-auto print:overflow-visible"
              }
            >
              {results.wards.wards.map((ward, index) => (
                <div
                  className="flex flex-col justify-center border-b border-[#e5edef] px-4 py-3 text-[.8rem] last:border-b-0 print:break-inside-avoid"
                  key={index}
                >
                  <strong
                    className={`${preview ? "" : "line-clamp-2"} font-medium text-[#263b40] print:line-clamp-none`}
                    title={`${ward.municipality} — Ward ${ward.ward_number}`}
                  >
                    {ward.municipality} — Ward {ward.ward_number}
                  </strong>
                  <span className="mt-1 block text-[.75rem] text-[#71858b]">
                    {ward.district} · {ward.area_sqkm} km²
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      {"error" in results.population && (
        <p className="mt-2 mb-3 rounded-[6px] bg-[#fff1ef] p-[10px] text-[.87rem] leading-[1.5] text-[#a33432] [overflow-wrap:anywhere]">
          Population: {results.population.error}
        </p>
      )}
      {results.lulc_overlay && "error" in results.lulc_overlay && (
        <p className="mt-2 mb-3 rounded-[6px] bg-[#fff1ef] p-[10px] text-[.87rem] leading-[1.5] text-[#a33432] [overflow-wrap:anywhere]">
          Map overlay: {results.lulc_overlay.error}
        </p>
      )}
    </section>
  );
}
