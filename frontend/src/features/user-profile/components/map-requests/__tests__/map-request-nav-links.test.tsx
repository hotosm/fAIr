import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TOfflinePrediction } from "@/types";

const mappingMode = vi.hoisted(() => ({ value: "advanced" }));
const auth = vi.hoisted(() => ({ isAuthenticated: true, isStaff: false }));
const setShowShareModal = vi.hoisted(() => vi.fn());
vi.mock("@/features/try-fair/utils/start-mapping-store", () => ({
  useStartMappingStore: (
    select: (state: { setShowShareModal: typeof setShowShareModal }) => unknown,
  ) => select({ setShowShareModal }),
}));
vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({
    isAuthenticated: auth.isAuthenticated,
    user: { osm_id: 7, is_staff: auth.isStaff },
  }),
}));
vi.mock("@/features/dataset-catalog/components/publish-box", () => ({
  PublishDialog: ({ isOpened }: { isOpened: boolean }) =>
    isOpened ? <div role="dialog">publish form</div> : null,
  PublishIcon: () => null,
}));
vi.mock("@/features/try-fair/components/mobile/mobile-map-toolbar", () => ({
  MapActionsMenu: ({
    actions,
  }: {
    actions: { label: string; onClick: () => void }[];
  }) => (
    <ul>
      {actions.map(({ label, onClick }) => (
        <li key={label}>
          <button type="button" onClick={onClick}>
            {label}
          </button>
        </li>
      ))}
    </ul>
  ),
}));
vi.mock("@/features/try-fair/components/mapping-mode", () => ({
  default: ({ variant }: { variant?: string }) => (
    <div data-testid="mapping-mode" data-variant={variant} />
  ),
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ mappingMode: mappingMode.value }),
}));

const { MapRequestNavLinks, MapRequestMapMenu, mapRequestShareNote } =
  await import("@/features/user-profile/components/map-requests/map-request-nav-links");

const prediction = (
  owner: number,
  resultsReady = true,
  visibility = "private",
) =>
  ({
    id: 13,
    user: { osm_id: owner },
    results_ready: resultsReady,
    visibility,
  }) as unknown as TOfflinePrediction;

afterEach(() => {
  cleanup();
  mappingMode.value = "advanced";
  auth.isAuthenticated = true;
  auth.isStaff = false;
  setShowShareModal.mockClear();
});

describe("MapRequestNavLinks", () => {
  it("opens the publish dialog when the owner presses Publish in Advanced mode", () => {
    render(<MapRequestNavLinks prediction={prediction(7)} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("publish form");
  });

  it("names the action Published once the result is public", () => {
    render(<MapRequestNavLinks prediction={prediction(7, true, "public")} />);
    expect(
      screen.getByRole("button", { name: "Published" }),
    ).toBeInTheDocument();
  });

  it("offers only Share in Basic mode", () => {
    mappingMode.value = "basic";
    render(<MapRequestNavLinks prediction={prediction(7)} />);
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
  });

  it("offers no Publish to someone else's or an unfinished result", () => {
    const { rerender } = render(
      <MapRequestNavLinks prediction={prediction(8)} />,
    );
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    rerender(<MapRequestNavLinks prediction={prediction(7, false)} />);
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
  });

  it("lets an admin publish someone else's result", () => {
    auth.isStaff = true;
    render(<MapRequestNavLinks prediction={prediction(8)} />);
    expect(screen.getByRole("button", { name: "Publish" })).toBeInTheDocument();
  });

  it("lists Share and Publish in the phone map Menu, and Publish opens its dialog", () => {
    render(<MapRequestMapMenu prediction={prediction(7)} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(setShowShareModal).toHaveBeenCalledWith(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("publish form");
  });

  it("offers the mode switch beside the phone map Menu to signed-in users", () => {
    render(<MapRequestMapMenu prediction={prediction(7)} />);
    expect(screen.getByTestId("mapping-mode")).toHaveAttribute(
      "data-variant",
      "chip",
    );
  });

  it("leaves the mode switch out for signed-out visitors, as the desktop header does", () => {
    auth.isAuthenticated = false;
    render(<MapRequestMapMenu prediction={prediction(7)} />);
    expect(screen.queryByTestId("mapping-mode")).toBeNull();
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
  });

  it("lists only Share in the phone map Menu in Basic mode", () => {
    mappingMode.value = "basic";
    render(<MapRequestMapMenu prediction={prediction(7)} />);
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
  });
});

describe("mapRequestShareNote", () => {
  it("says only the owner and admins can open a private result", () => {
    expect(mapRequestShareNote(prediction(7))).toMatch(
      /^Only the owner and fAIr admins/,
    );
  });

  it("says anyone can open a published result", () => {
    expect(mapRequestShareNote(prediction(7, true, "public"))).toMatch(
      /^Anyone with this link/,
    );
  });
});
