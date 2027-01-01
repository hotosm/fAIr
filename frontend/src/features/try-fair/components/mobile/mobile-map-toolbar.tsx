import { useRef, useState } from "react";
import { DropDown } from "@/components/ui/dropdown";
import {
  ChevronDownIcon,
  ElipsisIcon,
  CloudDownloadIcon,
  MapIcon,
} from "@/components/ui/icons";
import { HistoryIcon } from "@/components/ui/icons/refresh-icon";
import { ShareIcon } from "@/components/ui/icons/share-icon";
import { DropdownPlacement } from "@/enums";
import MappingMode from "@/features/try-fair/components/mapping-mode";
import { useTryFairActions } from "@/features/try-fair/hooks/use-try-fair-actions";
import { useDropdownMenu } from "@/hooks/use-dropdown-menu";
import type { IconProps } from "@/types";
import { cn } from "@/utils";

type MenuAction = {
  label: string;
  Icon: React.FC<IconProps>;
  onClick: () => void;
  disabled?: boolean;
};

/**
 * Floating chips at the top of the map on phones: the Basic/Advanced mode
 * switch and a "Menu" with the actions the desktop header shows as buttons.
 */
export const MobileMapToolbar = () => {
  const {
    isAuthenticated,
    hasPredictions,
    downloadResults,
    mapLargeArea,
    share,
    togglePredictionHistory,
  } = useTryFairActions();
  const actions: MenuAction[] = [
    {
      label: isAuthenticated ? "Request larger area" : "Log in",
      Icon: MapIcon,
      onClick: mapLargeArea,
    },
    {
      label: "Download results",
      Icon: CloudDownloadIcon,
      onClick: downloadResults,
      disabled: !hasPredictions,
    },
    { label: "Share", Icon: ShareIcon, onClick: share },
    {
      label: "Recent runs",
      Icon: HistoryIcon,
      onClick: togglePredictionHistory,
    },
  ];

  return (
    <div className="absolute left-3 top-3 z-10 flex items-center gap-2">
      <div className="sm:hidden">
        <MappingMode variant="chip" />
      </div>

      <MapActionsMenu actions={actions} />
    </div>
  );
};

/** The "Menu" chip on a phone map, listing actions the desktop header shows as buttons. */
export const MapActionsMenu = ({ actions }: { actions: MenuAction[] }) => {
  const { dropdownRef, onDropdownHide } = useDropdownMenu();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <DropDown
      ref={dropdownRef}
      placement={DropdownPlacement.BOTTOM_START}
      disableCheveronIcon
      onDropdownShow={() => setIsMenuOpen(true)}
      onDropdownHide={() => setIsMenuOpen(false)}
      triggerComponent={
        <button
          type="button"
          ref={triggerRef}
          aria-haspopup="true"
          aria-expanded={isMenuOpen}
          data-tour="menu"
          className="flex h-9 items-center gap-2 rounded-full bg-white px-3 text-sm text-dark shadow-md"
        >
          <ElipsisIcon className="w-4" aria-hidden="true" />
          Menu
          <ChevronDownIcon
            className={cn(
              "h-2 w-3 transition-transform",
              isMenuOpen && "rotate-180",
            )}
          />
        </button>
      }
    >
      <ul
        className="min-w-[190px] rounded-lg bg-white p-1"
        // Runs before Shoelace's Escape handler, which focuses its trigger wrapper; that can't take focus.
        onKeyDownCapture={(event) =>
          event.key === "Escape" && triggerRef.current?.focus()
        }
      >
        {actions.map(({ label, Icon, onClick, disabled }) => (
          <li key={label}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                // Shoelace drawers and dialogs return focus to the element focused when they opened; the menu item is hidden by then.
                triggerRef.current?.focus();
                onDropdownHide();
                onClick();
              }}
              className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm text-dark hover:bg-light-gray disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Icon className="size-4 shrink-0" />
              {label}
            </button>
          </li>
        ))}
      </ul>
    </DropDown>
  );
};
