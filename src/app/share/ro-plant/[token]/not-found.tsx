import { Logo } from "@/components/brand/logo";
import { brand } from "@/lib/brand";

// Same message for expired, removed and mistyped links.
export default function LinkUnavailable() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo height={36} />
      <h1 className="text-xl font-bold">This link is no longer available</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        It may have expired or been removed. Please ask {brand.company} for a new link.
      </p>
    </main>
  );
}
