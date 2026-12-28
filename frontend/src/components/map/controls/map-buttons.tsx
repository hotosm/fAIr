import type { Map } from "maplibre-gl";
import type { ReactNode } from "react";
import { ZoomControls } from "@/components/map/controls/zoom-control";

/** Zoom buttons in the top right corner, with further buttons joined under them. */
export const MapButtons = ({
  map,
  children,
  below,
}: {
  map: Map;
  children?: ReactNode;
  /** A separate group under the zoom buttons. */
  below?: ReactNode;
}) => (
  <div className="absolute top-5 right-3 map-elements-z-index flex flex-col gap-y-4">
    <div className="flex bg-white rounded-[4px] border border-gray-border md:border-0 shadow-sm flex-col gap-y-0">
      <ZoomControls
        map={map}
        rounded={false}
        className="gap-y-0"
        buttonClassName="size-8 p-1.5 bg-white border-0 flex items-center justify-center text-dark rounded-none"
        zoomInClassName="border-b text-dark border-[#E4E4E4] border-t-0 border-x-0 rounded-t-[4px]"
        zoomOutClassName="border-b text-dark border-[#E4E4E4] border-t-0 border-x-0 rounded-none"
        iconClassName="size-4 p-0 text-base leading-none"
      />
      {children}
    </div>
    {below && (
      <div className="flex bg-white rounded-[4px] border border-gray-border md:border-0 shadow-sm flex-col gap-y-0">
        {below}
      </div>
    )}
  </div>
);
