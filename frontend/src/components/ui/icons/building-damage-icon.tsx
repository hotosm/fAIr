import { IconProps } from "@/types";
import React from "react";

export const BuildingDamageIcon: React.FC<IconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="12"
    height="12"
    fill="none"
    {...props}
    viewBox="0 0 12 12"
  >
    <path
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
      d="M2.5 1.25h7a1.25 1.25 0 0 1 1.25 1.25v8.875H1.25V2.5A1.25 1.25 0 0 1 2.5 1.25zM6.6 1.25 5.3 3.9l1.4.9-1.2 2.7.6.2 1.5-3.2-1.4-.9 1.1-2.35zM2.75 7.75h1.5v1.5h-1.5zM7.75 7.75h1.5v1.5h-1.5zM5.25 9.25h1.5v2.125h-1.5z"
    />
  </svg>
);
