"use client";

import { CopyIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

export function CopyLinkButton({ url, label }: { url: string; label: string }) {
  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={`Copy link for ${label}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          toast.success("Link copied");
        } catch {
          // Clipboard access can be blocked (e.g. plain http): offer the text instead.
          window.prompt("Copy this link:", url);
        }
      }}
    >
      <CopyIcon /> Copy
    </Button>
  );
}
