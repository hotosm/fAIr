import { IconProps } from "@/types";
import React from "react";

export const CompareIcon: React.FC<IconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="14"
    height="14"
    {...props}
    fill="none"
    viewBox="0 0 16 16"
  >
    <path stroke="currentColor" strokeLinecap="round" d="M8 2v12"></path>
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M5 5.5 2.5 8 5 10.5M11 5.5 13.5 8 11 10.5"
    ></path>
  </svg>
);
