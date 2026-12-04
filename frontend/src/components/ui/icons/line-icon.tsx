import { IconProps } from "@/types";
import React from "react";

export const LineIcon: React.FC<IconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="16"
    height="16"
    {...props}
    fill="none"
    viewBox="0 0 16 16"
  >
    <circle
      cx="2.667"
      cy="12.667"
      r="1.333"
      stroke="#2C3038"
      strokeLinecap="round"
    ></circle>
    <circle
      cx="7.333"
      cy="6"
      r="1.333"
      stroke="#2C3038"
      strokeLinecap="round"
    ></circle>
    <circle
      cx="13.333"
      cy="3.333"
      r="1.333"
      stroke="#2C3038"
      strokeLinecap="round"
    ></circle>
    <path
      stroke="#2C3038"
      strokeLinecap="round"
      d="m3.432 11.575 3.135-4.483m1.98-1.632 3.57-1.587"
    ></path>
  </svg>
);
