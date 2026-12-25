import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PlantViewer } from "@/components/ro-plant/plant-viewer";
import { brand } from "@/lib/brand";
import { isShareTokenValid } from "@/server/plant-share";

// Public page for clients: no login, no app navigation, nothing but the
// model. The token is checked in the database on every request.

export const metadata: Metadata = {
  title: { absolute: `RO plant · ${brand.company}` },
  description: `Interactive 3D reverse osmosis plant by ${brand.company}.`,
};

export default async function SharedPlantPage({ params }: PageProps<"/share/ro-plant/[token]">) {
  const { token } = await params;
  if (!(await isShareTokenValid(token))) notFound();

  return (
    <main className="h-dvh">
      <PlantViewer />
    </main>
  );
}
