// The timeline (docs/plans/phase-9.md): the graph as it was on a day, played from the first page to today.
import { useEffect, useState } from "react";
import type { Data } from "./graph/types";
import { shownAt } from "./graph/data";

const STEP_MS = 110;
const STEPS = 80; // a long history skips days, so a run from start to end takes about 9 s at most

/** "3 Nov 2026", the same on every machine. */
export function dayName(day: string): string {
  if (!day) return "No date";
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

interface Props {
  data: Data;
  day: string;
  onDay: (day: string) => void;
  onClose: () => void;
}

export function GraphTimeline({ data, day, onDay, onClose }: Props) {
  const [playing, setPlaying] = useState(false);
  const { days } = data;
  const end = days.length - 1;
  // The vault can change while the timeline is open: a day that's gone becomes the last one before it.
  const at = Math.max(0, days.filter((d) => d <= day).length - 1);

  useEffect(() => {
    if (!playing) return;
    if (at >= end) return setPlaying(false);
    const t = setTimeout(() => onDay(days[Math.min(end, at + Math.max(1, Math.ceil(days.length / STEPS)))]), STEP_MS);
    return () => clearTimeout(t);
  }, [playing, at, end, days, onDay]);

  const go = (i: number) => {
    setPlaying(false);
    onDay(days[Math.min(end, Math.max(0, i))]);
  };
  const count = shownAt(data, days[at]).nodes;

  return (
    <div className="graph-timeline" role="group" aria-label="Timeline">
      <button
        type="button"
        className="btn btn-active"
        onClick={() => {
          if (!playing && at >= end) onDay(days[0]);
          setPlaying(!playing);
        }}
      >
        {playing ? "Pause" : "Play"}
      </button>
      <button type="button" className="btn icon-btn" aria-label="Previous day" onClick={() => go(at - 1)}>
        ‹
      </button>
      <input
        type="range"
        min={0}
        max={end}
        value={at}
        aria-label="Day"
        aria-valuetext={`${dayName(days[at])}, ${count} of ${data.nodes.length} pages`}
        onChange={(e) => go(Number(e.target.value))}
      />
      <button type="button" className="btn icon-btn" aria-label="Next day" onClick={() => go(at + 1)}>
        ›
      </button>
      <span className="timeline-day">
        {dayName(days[at])} · {count} of {data.nodes.length} pages
      </span>
      <button type="button" className="btn" aria-label="Close timeline" onClick={onClose}>
        Close
      </button>
    </div>
  );
}
