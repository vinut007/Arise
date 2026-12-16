import React from "react";
import plusSvg from "@/assets/plus.svg";

export default function ImagePlus({ size = 22, className }: { size?: number; className?: string }) {
  return <img src={plusSvg.src} alt="Plus" width={size} height={size} aria-hidden="true" style={{ width: size, height: size }} />;
}
