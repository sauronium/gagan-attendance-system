import "server-only";

import { randomBytes } from "node:crypto";

import { and, desc, eq, gt, isNull, or } from "drizzle-orm";

import { db } from "@/db";
import { employees, plantShareLinks } from "@/db/schema";
import { logAudit } from "@/lib/audit";
import { env } from "@/lib/env";

// Share links for the RO plant model (/share/ro-plant/<token>).

const TOKEN_BYTES = 24;
const TOKEN = /^[\w-]{32}$/;

const shareUrl = (token: string) => `${env.appUrl.replace(/\/+$/, "")}/share/ro-plant/${token}`;

export async function listShareLinks() {
  const rows = await db
    .select({
      id: plantShareLinks.id,
      token: plantShareLinks.token,
      label: plantShareLinks.label,
      expiresAt: plantShareLinks.expiresAt,
      createdAt: plantShareLinks.createdAt,
      createdByName: employees.name,
    })
    .from(plantShareLinks)
    .innerJoin(employees, eq(employees.id, plantShareLinks.createdBy))
    .orderBy(desc(plantShareLinks.id));
  const now = Date.now();
  return rows.map(({ token, ...r }) => ({
    ...r,
    url: shareUrl(token),
    expired: r.expiresAt !== null && r.expiresAt.getTime() <= now,
  }));
}

export async function createShareLink(input: { label: string; expiresAt: Date | null }, actorId: number) {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const [row] = await db
    .insert(plantShareLinks)
    .values({ ...input, token, createdBy: actorId })
    .$returningId();
  // The token is left out of the audit log: it is what grants access.
  await logAudit({ actorId, tableName: "plant_share_links", recordId: row.id, action: "create", after: input });
}

export async function removeShareLink(id: number, actorId: number) {
  const [link] = await db
    .select({ label: plantShareLinks.label, expiresAt: plantShareLinks.expiresAt })
    .from(plantShareLinks)
    .where(eq(plantShareLinks.id, id));
  if (!link) return;
  await db.delete(plantShareLinks).where(eq(plantShareLinks.id, id));
  await logAudit({ actorId, tableName: "plant_share_links", recordId: id, action: "delete", before: link });
}

/** True while the link exists and hasn't expired. */
export async function isShareTokenValid(token: string): Promise<boolean> {
  if (!TOKEN.test(token)) return false;
  const [row] = await db
    .select({ token: plantShareLinks.token })
    .from(plantShareLinks)
    .where(
      and(
        eq(plantShareLinks.token, token),
        or(isNull(plantShareLinks.expiresAt), gt(plantShareLinks.expiresAt, new Date())),
      ),
    );
  // The column's collation ignores case; the token must match exactly.
  return row?.token === token;
}
