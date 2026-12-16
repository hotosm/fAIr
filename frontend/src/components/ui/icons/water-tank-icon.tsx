import { IconProps } from "@/types";
import React from "react";

export const WaterTankIcon: React.FC<IconProps> = (props) => (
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
      d="M2.25 2.75c0-.75 1.7-1.5 3.75-1.5s3.75.75 3.75 1.5V7a.75.75 0 0 1-.75.75H3A.75.75 0 0 1 2.25 7zM2.25 3.75v.6h7.5v-.6zM2.25 5.5v.6h7.5v-.6z"
    />
    <path
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
      d="M3.1 7.75h.8v3.5h-.8zM8.1 7.75h.8v3.5h-.8zM3.9 9.25h4.2v.6H3.9z"
    />
  </svg>
);
