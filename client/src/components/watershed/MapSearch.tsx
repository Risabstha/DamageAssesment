import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import { LoaderCircle, Menu, Search } from "lucide-react";
import { useMenu } from "../../stores/menuContext";
import Tooltip from "@mui/material/Tooltip";

type SearchResult = {
  address: string;
  longitude: number;
  latitude: number;
};

//? Esri World Geocoding : it is used for searching locations by address or place name on all base maps
function parseResults(data: unknown): SearchResult[] {
  if (
    !data ||
    typeof data !== "object" ||
    !("candidates" in data) ||
    !Array.isArray(data.candidates)
  ) {
    throw new Error("Invalid search response.");
  }
  return data.candidates.map((candidate: unknown) => {
    if (
      !candidate ||
      typeof candidate !== "object" ||
      !("address" in candidate) ||
      typeof candidate.address !== "string" ||
      !candidate.address ||
      !("location" in candidate) ||
      !candidate.location ||
      typeof candidate.location !== "object" ||
      !("x" in candidate.location) ||
      !("y" in candidate.location) ||
      typeof candidate.location.x !== "number" ||
      typeof candidate.location.y !== "number" ||
      !Number.isFinite(candidate.location.x) ||
      !Number.isFinite(candidate.location.y) ||
      Math.abs(candidate.location.x) > 180 ||
      Math.abs(candidate.location.y) > 90
    ) {
      throw new Error("Invalid search result.");
    }
    return {
      address: candidate.address,
      longitude: candidate.location.x,
      latitude: candidate.location.y,
    };
  });
}

export default function MapSearch({
  onSelect,
}: {
  onSelect: (latitude: number, longitude: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);

  const { menuOpen, setMenuOpen, toggleMenu } = useMenu();

  useEffect(() => () => request.current?.abort(), []);

  async function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = query.trim();
    request.current?.abort();
    if (!text) {
      setResults([]);
      setLoading(false);
      setMessage("Enter a place or address.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setResults([]);
    setMessage("");
    const params = new URLSearchParams({
      SingleLine: text,
      f: "json",
      outSR: "4326",
      maxLocations: "5",
    });
    try {
      const response = await fetch(
        `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?${params}`,
        {
          signal: controller.signal,
          credentials: "omit",
          referrerPolicy: "strict-origin",
        },
      );
      if (!response.ok) throw new Error(`Search failed (${response.status}).`);
      const matches = parseResults((await response.json()) as unknown);
      if (controller.signal.aborted) return;
      setResults(matches);
      if (!matches.length) setMessage("No locations found.");
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error("Map search failed:", error);
      setMessage("Location search is unavailable. Please try again.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <>
      {!menuOpen && (
        <div className="absolute right-3 top-3 z-[1000] max-w-[400px] md:w-[350px] print:hidden ">
          <form
            onSubmit={search}
            role="search"
            aria-label="Search map locations"
            className="flex items-center rounded-full border border-slate-200 bg-white shadow-md"
          >
            <Tooltip
              title="Menu"
              arrow
              placement="bottom"
              slotProps={{ popper: { sx: { zIndex: 10000 } } }}
            >
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="ml-4 mr-2 text-[#183c40] hover:text-[#4e8b64] cursor-pointer"
              >
                <Menu />
              </button>
            </Tooltip>
            <input
              type="search"
              aria-label="Search for a place or address"
              placeholder="Search for a location"
              maxLength={200}
              value={query}
              onChange={(event) => {
                request.current?.abort();
                request.current = null;
                setLoading(false);
                setQuery(event.target.value);
                setResults([]);
                setMessage("");
              }}
              className="min-w-0 flex-1 rounded-l-lg bg-transparent px-3 py-2 text-sm text-[#183c40] outline-none "
            />
            <Tooltip
              title="Search"
              arrow
              placement="bottom"
              slotProps={{ popper: { sx: { zIndex: 10000 } } }}
            >
              <button
                title="Search"
                type="submit"
                aria-label="Search"
                className="flex h-10 w-10 pr-1 items-center justify-center cursor-pointer rounded-r-full text-sky-700 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-600"
              >
                {loading ? (
                  <LoaderCircle
                    size={18}
                    className="animate-spin motion-reduce:animate-none text-[#183c40] "
                  />
                ) : (
                  <Search size={18} className="text-[#183c40] " />
                )}
              </button>
            </Tooltip>
          </form>
          {(results.length > 0 || message) && (
            <div className="mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
              {message && (
                <p role="status" className="px-3 py-2 text-xs text-slate-600">
                  {message}
                </p>
              )}
              {results.length > 0 && (
                <ul
                  aria-label="Location search results"
                  className="max-h-48 overflow-y-auto"
                >
                  {results.map((result, index) => (
                    <li key={`${result.longitude}-${result.latitude}-${index}`}>
                      <button
                        type="button"
                        className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-sky-50 focus-visible:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-600"
                        onClick={() => {
                          onSelect(result.latitude, result.longitude);
                          setQuery(result.address);
                          setResults([]);
                        }}
                      >
                        {result.address}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="border-t border-slate-100 px-3 py-1 text-[10px] text-slate-500">
                Search powered by Esri
              </p>
            </div>
          )}
        </div>
      )}
    </>
  );
}
