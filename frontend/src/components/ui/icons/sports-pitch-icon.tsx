import { IconProps } from "@/types";
import React from "react";

export const SportsPitchIcon: React.FC<IconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="14"
    height="14"
    fill="none"
    {...props}
    viewBox="0 0 14 14"
  >
    <path
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
      d="M2.5 2.5h9a1.75 1.75 0 0 1 1.75 1.75v5.5a1.75 1.75 0 0 1-1.75 1.75h-9A1.75 1.75 0 0 1 .75 9.75v-5.5A1.75 1.75 0 0 1 2.5 2.5zM6.6 3.5V5h.8V3.5zM6.6 9v1.5h.8V9zM9 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM8.25 7a1.25 1.25 0 1 0-2.5 0 1.25 1.25 0 0 0 2.5 0zM1.9 5.4v3.2h1.2V5.4zM10.9 5.4v3.2h1.2V5.4z"
    />
  </svg>
);
