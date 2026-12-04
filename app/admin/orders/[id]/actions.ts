"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/roles";
import { notify } from "@/lib/email/notify";
import { assertTransition, isStaffMove, ORDER_STATUSES, PipelineError, STATUS_LABELS, type OrderStatus } from "@/lib/orders/pipeline";
import { moveOrder } from "@/lib/orders/status";
import { generateProductionFiles } from "@/lib/production/files";
import { issueProof } from "@/lib/production/proofs";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Staff actions. requireAdmin() guards every one (the middleware only guards
 * pages). Writes use the service role because they touch storage in the
 * customer's folders; the acting admin is recorded on every history/log row.
 */

const back = (id: string, q: Record<string, string>) => `/admin/orders/${id}?${new URLSearchParams(q).toString()}`;

async function loadJob(orderId: string) {
  if (!z.string().uuid().safeParse(orderId).success) redirect("/admin");
  const { user } = await requireAdmin();
  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("id, status, payment_status, archived, order_items(id, proofs(id, version, status))")
    .eq("id", orderId)
    .single();
  if (!order) redirect("/admin");
  const item = order.order_items?.[0] as { id: string; proofs: { id: string; version: number; status: string }[] } | undefined;
  const latest = item ? [...item.proofs].sort((a, b) => b.version - a.version)[0] : undefined;
  return { user, admin, order, item, latest, status: order.status as OrderStatus };
}

export async function advance(orderId: string, to: string, formData: FormData) {
  const { user, admin, order, item, latest, status } = await loadJob(orderId);
  const target = to as OrderStatus;
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  if (!ORDER_STATUSES.includes(target) || !isStaffMove(status, target) || !item) {
    redirect(back(orderId, { error: `Staff can't move a job from ${STATUS_LABELS[status]} to ${target}.` }));
  }

  try {
    assertTransition(status, target, { paid: order.payment_status === "paid", proofApproved: latest?.status === "approved" });

    if (status === "artwork" && target === "proof") {
      // issue the next proof from the customer's current design
      if (latest?.status === "pending") throw new PipelineError(`Proof v${latest.version} is already waiting for the customer.`);
      const { version } = await issueProof(admin, { orderItemId: item.id, actorId: user.id, note: note || undefined });
      await moveOrder(admin, orderId, "artwork", "proof", user.id, note || `Proof v${version} issued by the studio`);
      await notify({ type: "proof_ready", orderId, version });
    } else if (status === "proof" && target === "artwork") {
      // withdraw the pending proof so the artwork can be reworked
      if (latest?.status === "pending") {
        const reason = note || "Withdrawn by the studio for rework";
        await admin.from("proofs").update({ status: "changes_requested", customer_note: reason }).eq("id", latest.id).eq("status", "pending");
        await admin.from("approval_logs").insert({ proof_id: latest.id, action: "changes_requested", actor_id: user.id, note: reason });
      }
      await moveOrder(admin, orderId, "proof", "artwork", user.id, note || "Proof withdrawn by the studio");
      await notify({ type: "status_changed", orderId, to: "artwork", note: note || undefined });
    } else if (status === "production" && target === "completed") {
      const { count } = await admin.from("production_files").select("id", { count: "exact", head: true }).eq("order_item_id", item.id);
      if (!count) throw new PipelineError("Generate the print files before completing the job.");
      await moveOrder(admin, orderId, "production", "completed", user.id, note || "Job completed");
      await notify({ type: "status_changed", orderId, to: "completed", note: note || undefined });
    } else {
      const moved = await moveOrder(admin, orderId, status, target, user.id, note || `Moved to ${STATUS_LABELS[target]}`);
      if (!moved) throw new PipelineError("Someone else updated this job. Refresh and try again.");
      await notify({ type: "status_changed", orderId, to: target, note: note || undefined });
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Could not update the job.";
    redirect(back(orderId, { error: msg }));
  }
  revalidatePath(`/admin/orders/${orderId}`);
  redirect(back(orderId, { msg: `Moved to ${STATUS_LABELS[target]}.` }));
}

/** First proof when the automatic one failed (order paid, still at ORDER/ARTWORK with no proof). */
export async function createFirstProof(orderId: string) {
  const { user, admin, item, latest, status } = await loadJob(orderId);
  if (!item || latest || (status !== "order" && status !== "artwork")) {
    redirect(back(orderId, { error: "This job already has a proof." }));
  }
  try {
    if (status === "order") await moveOrder(admin, orderId, "order", "artwork", user.id, "Artwork taken on by the studio");
    const { version } = await issueProof(admin, { orderItemId: item.id, actorId: user.id });
    await moveOrder(admin, orderId, "artwork", "proof", user.id, `Proof v${version} issued by the studio`);
    await notify({ type: "proof_ready", orderId, version });
  } catch (e) {
    redirect(back(orderId, { error: e instanceof Error ? e.message : "Could not create the proof." }));
  }
  revalidatePath(`/admin/orders/${orderId}`);
  redirect(back(orderId, { msg: "Proof v1 sent to the customer." }));
}

export async function regenerateFiles(orderId: string) {
  const { admin, item } = await loadJob(orderId);
  if (!item) redirect(back(orderId, { error: "No order line." }));
  let msg: string;
  try {
    const res = await generateProductionFiles(admin, item.id);
    msg = `Generated ${res.files.length} file(s).${res.warnings.length ? ` ${res.warnings.join(" ")}` : ""}`;
  } catch (e) {
    redirect(back(orderId, { error: e instanceof Error ? e.message : "File generation failed." }));
  }
  revalidatePath(`/admin/orders/${orderId}`);
  redirect(back(orderId, { msg }));
}

export async function setArchived(orderId: string, archived: boolean) {
  const { admin, status } = await loadJob(orderId);
  if (archived && status !== "completed") redirect(back(orderId, { error: "Only completed jobs go to the archive." }));
  await admin.from("orders").update({ archived }).eq("id", orderId);
  revalidatePath(`/admin/orders/${orderId}`);
  redirect(back(orderId, { msg: archived ? "Archived. Find it under Jobs → Archive." : "Restored from the archive." }));
}
