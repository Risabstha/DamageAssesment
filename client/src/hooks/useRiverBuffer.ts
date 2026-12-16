import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "../api/Api";
import { getRiverBuffers } from "../api/watershed/RiverStreamsApi";
import type { CombinedRiverBuffer } from "../api/watershed/RiverStreamsApi";

type Result = {
  key: string;
  selection: string;
  buffer: CombinedRiverBuffer | null;
  error: string;
};

export function useRiverBuffer(streamIds: number[], distance: number | null) {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  const selection = [...streamIds].sort((a, b) => a - b).join(",");
  const key =
    !selection || distance === null
      ? null
      : `${selection}:${distance}:${attempt}`;

  useEffect(() => {
    if (!selection || distance === null) return;

    const requestKey = `${selection}:${distance}:${attempt}`;
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      try {
        const buffer = await getRiverBuffers(
          selection.split(",").map(Number),
          distance,
          controller.signal,
        );

        if (!controller.signal.aborted) {
          setResult({
            key: requestKey,
            selection,
            buffer,
            error: "",
          });
        }
      } catch (error: unknown) {
        if (!controller.signal.aborted) {
          setResult({
            key: requestKey,
            selection,
            buffer: null,
            error: errorMessage(error, "Could not create buffer."),
          });
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [selection, distance, attempt]);

  const current = result?.key === key ? result : null;
  return {
    buffer: current?.buffer ?? null,
    // Keep showing the previous buffer for the same selection while a new distance loads.
    preview:
      key === null
        ? null
        : (current?.buffer ??
          (result?.selection === selection ? (result?.buffer ?? null) : null)),
    error: current?.error ?? "",
    loading: key !== null && !current,
    retry: useCallback(() => setAttempt((value) => value + 1), []),
  };
}
