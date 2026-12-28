import { useId } from "react";
import {
  ChevronDownIcon,
  FilterIcon,
  RefreshIcon,
} from "@/components/ui/icons";
import { ToolTip } from "@/components/ui/tooltip";
import {
  NO_RESULT_FILTER,
  type ResultFilter,
  type ResultFilterOptions,
} from "@/features/user-profile/components/map-requests/result-filters";

const midSentence = (label: string) =>
  /^[A-Z][a-z]*(\s|$)/.test(label)
    ? `${label.charAt(0).toLowerCase()}${label.slice(1)}`
    : label;

export const ResultFiltersPanel = ({
  options,
  filter,
  onChange,
  shown,
  total,
}: {
  options: ResultFilterOptions;
  filter: ResultFilter;
  onChange: (filter: ResultFilter) => void;
  /** Left out for a result drawn from tiles, which can't count what a filter hides. */
  shown?: number;
  total: number;
}) => {
  const idPrefix = useId();
  if (!options.thresholds.length && !options.choices.length) return null;

  const setMinimum = (name: string, value: number) =>
    onChange({ ...filter, minimums: { ...filter.minimums, [name]: value } });

  const toggle = (name: string, value: string | number | boolean) => {
    const hidden = filter.hidden[name] ?? [];
    onChange({
      ...filter,
      hidden: {
        ...filter.hidden,
        [name]: hidden.includes(value)
          ? hidden.filter((item) => item !== value)
          : [...hidden, value],
      },
    });
  };

  const isActive =
    Object.values(filter.minimums).some((min) => min > 0) ||
    Object.values(filter.hidden).some((values) => values.length);

  const totalText = `${total.toLocaleString()} ${isActive ? "total" : "features"}`;

  return (
    // Reset sits over the header row: a button inside <summary> would also toggle it.
    <div className="relative rounded-lg bg-frosted-blue px-3 py-2.5">
      <details aria-label="Filter results" className="group text-xs">
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 font-semibold text-dark [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            <FilterIcon className="h-[15px] w-[15px]" aria-hidden="true" />
            Filter results
          </span>
          <span className="flex items-center gap-2">
            <span className="whitespace-nowrap font-normal text-grey tabular-nums">
              {shown === undefined
                ? totalText
                : `${shown.toLocaleString()} of ${total.toLocaleString()}`}
            </span>
            <span className="size-8 shrink-0" aria-hidden="true" />
            <ChevronDownIcon
              className="size-3 shrink-0 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </span>
        </summary>
        <div className="mt-3 space-y-3">
          <p className="sr-only" role="status">
            {shown === undefined
              ? totalText
              : `Showing ${shown.toLocaleString()} of ${total.toLocaleString()}`}
          </p>
          {options.thresholds.map(({ name, label }) => {
            const value = filter.minimums[name] ?? 0;
            const id = `${idPrefix}-${name}`;
            return (
              <div key={name} className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor={id} className="text-grey">
                    Minimum {midSentence(label)}
                  </label>
                  <span className="font-medium tabular-nums text-dark">
                    {value.toFixed(2)}
                  </span>
                </div>
                <input
                  id={id}
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={value}
                  onChange={(event) =>
                    setMinimum(name, Number(event.target.value))
                  }
                  className="h-1 w-full cursor-pointer appearance-none rounded-full accent-grey"
                  style={{
                    background: `linear-gradient(to right, #687075 0%, #687075 ${value * 100}%, #E5E7E8 ${value * 100}%, #E5E7E8 100%)`,
                  }}
                />
              </div>
            );
          })}

          {options.choices.map(({ name, label, options: values }) => (
            <fieldset key={name} className="space-y-1.5">
              <legend className="mb-1.5 text-grey first-letter:uppercase">
                {label}
              </legend>
              {values.map(({ value, label: valueLabel }) => (
                <label
                  key={String(value)}
                  className="flex cursor-pointer items-center gap-2 text-dark"
                >
                  <input
                    type="checkbox"
                    checked={!(filter.hidden[name] ?? []).includes(value)}
                    onChange={() => toggle(name, value)}
                    className="accent-primary"
                  />
                  <span className="inline-block first-letter:uppercase">
                    {valueLabel.replace(/_/g, " ")}
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </details>
      <div
        className={`absolute right-8 top-2.5 ${isActive ? "" : "pointer-events-none"}`}
      >
        <ToolTip content="Reset filters">
          <button
            type="button"
            aria-label="Reset filters"
            onClick={() => onChange(NO_RESULT_FILTER)}
            disabled={!isActive}
            className={`flex size-8 items-center justify-center rounded-md transition-opacity ${
              isActive
                ? "bg-[#F0EFEF] hover:bg-[#E5E4E4]"
                : "bg-[#F0EFEF] opacity-40 cursor-not-allowed"
            }`}
          >
            <RefreshIcon />
          </button>
        </ToolTip>
      </div>
    </div>
  );
};
