import "@/modules/ro-plant/styles.css";

import type { CSSProperties } from "react";

import { brand } from "@/lib/brand";
import { ROPlant } from "@/modules/ro-plant";

/** The interactive 3D RO plant. Fills its parent, so the parent needs a height. */
export function PlantViewer() {
  return <ROPlant title={brand.company} style={{ "--rop-font": "var(--font-sans)" } as CSSProperties} />;
}
