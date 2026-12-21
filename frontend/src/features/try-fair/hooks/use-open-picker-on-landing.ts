import { useEffect, useRef } from "react";
import { useAuth } from "@/app/providers/auth-provider";
import type { SavedUserState } from "@/features/try-fair/api/user-state";
import type { MappingModeType } from "@/features/try-fair/hooks/use-try-fair-params";

/** Opens the picker once on a bare link in Basic; links, saved projects and Advanced open on their map. */
export const useOpenPickerOnLanding = (
  project: SavedUserState | undefined,
  mappingMode: MappingModeType,
  openPicker: () => void,
  hasStartedOnMap: boolean,
) => {
  const { isAuthenticated, isAuthLoading } = useAuth();
  // Read on the first render, before the page writes its own params to the URL.
  const isBareLink = useRef(!project && !window.location.search);
  useEffect(() => {
    if (!isBareLink.current) return;
    // Anything the user starts while sign-in is pending cancels the open.
    if (hasStartedOnMap) isBareLink.current = false;
    if (!isBareLink.current || isAuthLoading) return;
    isBareLink.current = false;
    if (isAuthenticated && mappingMode === "advanced") return;
    openPicker();
  }, [
    hasStartedOnMap,
    isAuthLoading,
    isAuthenticated,
    mappingMode,
    openPicker,
  ]);
};
