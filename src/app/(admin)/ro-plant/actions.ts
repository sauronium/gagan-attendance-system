"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { type ActionState, actionError, formToObject, zf } from "@/lib/action";
import { env } from "@/lib/env";
import { assertViewer } from "@/lib/session";
import { addDays, todayIso, zonedMidnight } from "@/lib/time";
import { createShareLink, removeShareLink } from "@/server/plant-share";

// Share links are managed by the Super Admin only.
const SUPER = ["super_admin"] as const;

const HOUR = 3_600_000;
const durations = { "1h": HOUR, "24h": 24 * HOUR, "7d": 7 * 24 * HOUR, "30d": 30 * 24 * HOUR };

const createSchema = z
  .object({
    label: zf.text(150),
    validity: z.enum(["1h", "24h", "7d", "30d", "date", "permanent"]),
    until: zf.optDate(),
  })
  .superRefine((v, ctx) => {
    if (v.validity !== "date") return;
    if (!v.until) ctx.addIssue({ code: "custom", path: ["until"], message: "Pick a date" });
    else if (v.until < todayIso(env.timezone)) {
      ctx.addIssue({ code: "custom", path: ["until"], message: "Pick today or a later date" });
    }
  });

function expiryOf({ validity, until }: z.infer<typeof createSchema>): Date | null {
  if (validity === "permanent") return null;
  // A chosen date counts in full: the link stops at 11:59:59 pm that day.
  if (validity === "date") return new Date(zonedMidnight(addDays(until!, 1), env.timezone).getTime() - 1);
  return new Date(Date.now() + durations[validity]);
}

export async function createShareLinkAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const viewer = await assertViewer(SUPER);
    const data = createSchema.parse(formToObject(fd));
    await createShareLink({ label: data.label, expiresAt: expiryOf(data) }, viewer.employee.id);
    revalidatePath("/ro-plant");
    return { ok: true, message: "Link created. Copy it from the list." };
  } catch (e) {
    return actionError(e);
  }
}

export async function removeShareLinkAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const viewer = await assertViewer(SUPER);
    const { id } = z.object({ id: zf.id() }).parse(formToObject(fd));
    await removeShareLink(id, viewer.employee.id);
    revalidatePath("/ro-plant");
    return { ok: true, message: "Link removed. It no longer works." };
  } catch (e) {
    return actionError(e);
  }
}
