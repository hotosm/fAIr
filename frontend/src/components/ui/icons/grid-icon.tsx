import { IconProps } from "@/types";
import React from "react";

/** A square split into `cells` x `cells`; more cells reads as finer resolution. */
export const GridIcon: React.FC<IconProps & { cells: number }> = ({
  cells,
  ...props
}) => {
  const lines = Array.from(
    { length: cells - 1 },
    (_, i) => 0.5 + (12 * (i + 1)) / cells,
  );
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="13"
      height="13"
      fill="none"
      {...props}
      viewBox="0 0 13 13"
    >
      <path
        stroke="#141B34"
        strokeLinejoin="round"
        d="M.5 12.5h12V.5H.5z"
      ></path>
      <path
        stroke="#141B34"
        strokeWidth={cells > 3 ? 0.8 : 1}
        d={lines.map((at) => `M12.5 ${at}H.5M${at} .5v12`).join("")}
      ></path>
    </svg>
  );
};
