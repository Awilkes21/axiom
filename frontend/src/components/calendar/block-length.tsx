import { useState } from "react";
import { lengths } from "@/lib/practice";
import type { PracticeFormat } from "@/types/domain";

export function BlockLength({
  format,
  minutes,
  change,
  compact = false,
}: {
  format: PracticeFormat;
  minutes: number;
  change: (minutes: number) => void;
  compact?: boolean;
}) {
  const options = lengths(format);
  const [custom, edit] = useState(!options.includes(minutes));
  const [value, set] = useState(String(minutes));
  const label = compact ? "Block length" : "Duration";
  return (
    <label className={compact ? "inline" : undefined}>
      {custom && !compact ? "Duration (min)" : label}
      <select
        aria-label={label}
        value={custom ? "custom" : minutes}
        onChange={(e) => {
          const next = e.target.value;
          edit(next === "custom");
          if (next === "custom") set(String(minutes));
          else change(Number(next));
        }}
      >
        {options.map((n) => (
          <option key={n} value={n}>
            {n} min
          </option>
        ))}
        <option value="custom">Custom</option>
      </select>
      {custom && (
        <input
          type="number"
          aria-label={label + " in minutes"}
          placeholder="Minutes"
          min="1"
          max="1440"
          step={1}
          required
          value={value}
          onChange={(e) => {
            set(e.target.value);
            if (e.target.validity.valid) change(Number(e.target.value));
          }}
          onBlur={(e) => {
            if (!e.target.validity.valid && compact) set(String(minutes));
          }}
        />
      )}
    </label>
  );
}
