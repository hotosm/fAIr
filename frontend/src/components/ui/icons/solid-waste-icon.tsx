import { IconProps } from "@/types";
import React from "react";

export const SolidWasteIcon: React.FC<IconProps> = (props) => (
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
      d="M5.25 1h1.5a.75.75 0 0 1 .75.75v.5h2.5a.625.625 0 0 1 0 1.25h-8a.625.625 0 0 1 0-1.25h2.5v-.5A.75.75 0 0 1 5.25 1z"
    />
    <path
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
      d="M2.25 4.25h7.5l-.6 6.1a1 1 0 0 1-1 .9H3.85a1 1 0 0 1-1-.9zM4.6 5.6v4h.8v-4zM6.6 5.6v4h.8v-4z"
    />
  </svg>
);
