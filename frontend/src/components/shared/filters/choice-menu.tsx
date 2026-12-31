import { type KeyboardEvent, type RefObject, useRef } from "react";
import { DropDown } from "@/components/ui/dropdown";
import { ChevronDownIcon } from "@/components/ui/icons";
import { DropdownPlacement } from "@/enums";
import { useDropdownMenu } from "@/hooks/use-dropdown-menu";
import { cn } from "@/utils";

export const focusOnEscape =
  (trigger: RefObject<HTMLButtonElement | null>) => (event: KeyboardEvent) => {
    if (event.key === "Escape") trigger.current?.focus();
  };

export const OWNER_LABELS = {
  all: "All",
  pinned: "Pinned",
  mine: "Mine",
} as const;

export const VISIBILITY_LABELS = {
  all: "Any",
  public: "Public",
  private: "Private",
} as const;

export const SORT_LABELS = {
  models: "Most used",
  stars: "Most stars",
  newest: "Newest",
} as const;

export const DATE_SORT_LABELS = {
  newest: "Newest",
  oldest: "Oldest",
} as const;

export const ChoiceMenu = <TKey extends string>({
  name,
  labels,
  value,
  onChange,
  outlined = false,
}: {
  name: string;
  labels: Partial<Record<TKey, string>>;
  value: TKey;
  onChange: (key: TKey) => void;
  outlined?: boolean;
}) => {
  const { onDropdownHide, dropdownRef } = useDropdownMenu();
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <DropDown
      ref={dropdownRef}
      placement={DropdownPlacement.BOTTOM_START}
      distance={4}
      disableCheveronIcon
      triggerComponent={
        <button
          ref={triggerRef}
          type="button"
          aria-label={`${name}: ${labels[value]}`}
          className={cn(
            "flex min-h-11 items-center gap-2 text-sm text-dark",
            outlined
              ? "rounded-md border border-gray-border bg-white px-3"
              : "px-1",
          )}
        >
          {labels[value]}
          <ChevronDownIcon aria-hidden className="size-3" />
        </button>
      }
    >
      <div
        onKeyDown={focusOnEscape(triggerRef)}
        className="w-44 rounded-lg border border-gray-border bg-white p-1"
      >
        {(Object.keys(labels) as TKey[])
          .filter((key) => labels[key])
          .map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === value}
              onClick={() => {
                onChange(key);
                onDropdownHide();
              }}
              className={cn(
                "flex min-h-11 w-full items-center rounded-md px-3 text-left text-sm hover:bg-off-white",
                key === value ? "font-medium text-primary" : "text-dark",
              )}
            >
              {labels[key]}
            </button>
          ))}
      </div>
    </DropDown>
  );
};
