import { ExternalLinkIcon, LinkIcon } from "lucide-react";
import type { Metadata } from "next";

import { ActionDialog } from "@/components/app/action-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { LinkTabs } from "@/components/app/link-tabs";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { PlantViewer } from "@/components/ro-plant/plant-viewer";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { env } from "@/lib/env";
import { requireAdmin } from "@/lib/session";
import { formatDate, formatTime, todayIso } from "@/lib/time";
import { listShareLinks } from "@/server/plant-share";

import { removeShareLinkAction } from "./actions";
import { CopyLinkButton } from "./copy-link-button";
import { ShareLinkForm } from "./share-link-form";

export const metadata: Metadata = { title: "RO plant" };

type SearchParams = Promise<{ tab?: string }>;

export default async function RoPlantPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = await requireAdmin();
  const sp = await searchParams;
  // Only the Super Admin can see, create and remove links.
  const canShare = viewer.employee.role === "super_admin";
  const sharing = canShare && sp.tab === "links";

  return (
    <>
      <PageHeader title="RO plant" description="Interactive 3D model of the 50 m³/h two-stage reverse osmosis plant." />
      {canShare ? (
        <LinkTabs
          active={sharing ? "links" : "plant"}
          tabs={[
            { key: "plant", label: "Plant", href: "/ro-plant" },
            { key: "links", label: "Share links", href: "/ro-plant?tab=links" },
          ]}
        />
      ) : null}
      {sharing ? (
        <ShareLinks />
      ) : (
        <div className="h-[calc(100dvh-15rem)] min-h-[32rem] overflow-hidden rounded-xl border">
          <PlantViewer />
        </div>
      )}
    </>
  );
}

async function ShareLinks() {
  const tz = env.timezone;
  const links = await listShareLinks();

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_22rem]">
      <Card className="min-w-0 py-0">
        {links.length === 0 ? (
          <div className="p-6">
            <EmptyState icon={<LinkIcon />} title="No share links yet" description="Create a link to show the plant to a client without a login." />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>For</TableHead>
                <TableHead>Works until</TableHead>
                <TableHead className="hidden md:table-cell">Created</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {links.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="font-medium whitespace-normal">{l.label}</TableCell>
                  <TableCell>
                    {l.expired ? (
                      <StatusBadge label="Expired" tone="neutral" />
                    ) : l.expiresAt ? (
                      <>
                        {formatDate(l.expiresAt, tz)}
                        <div className="text-xs text-muted-foreground">{formatTime(l.expiresAt, tz)}</div>
                      </>
                    ) : (
                      <StatusBadge label="Permanent" tone="info" />
                    )}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {formatDate(l.createdAt, tz)}
                    <div className="text-xs text-muted-foreground">{l.createdByName}</div>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {l.expired ? null : (
                        <>
                          <CopyLinkButton url={l.url} label={l.label} />
                          <a
                            href={l.url}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Open link for ${l.label}`}
                            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                          >
                            <ExternalLinkIcon />
                          </a>
                        </>
                      )}
                      <ActionDialog
                        action={removeShareLinkAction}
                        hidden={{ id: l.id }}
                        title={`Remove the link for ${l.label}?`}
                        description="Anyone who opens it afterwards sees that it is no longer available. This can't be undone, but you can create a new link."
                        confirmLabel="Remove link"
                        destructive
                        trigger={<Button size="sm" variant="ghost">Remove</Button>}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Create a link</CardTitle>
          <CardDescription>Opens the plant model only, with no login. Anyone who has the link can use it.</CardDescription>
        </CardHeader>
        <CardContent>
          <ShareLinkForm today={todayIso(tz)} />
        </CardContent>
      </Card>
    </div>
  );
}
