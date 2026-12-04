import "server-only";
import { Resend } from "resend";
import { STATUS_LABELS, type OrderStatus } from "@/lib/orders/pipeline";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/utils/site";

/**
 * Transactional emails: order updates, proof status, completion alerts.
 * Never throws: a mail problem must not break an order. With no
 * RESEND_API_KEY the message is logged instead (local dev).
 * Resend's sandbox sender only delivers to the Resend account's own address.
 */

export type Notice =
  | { type: "order_confirmed"; orderId: string }
  | { type: "proof_ready"; orderId: string; version: number }
  | { type: "proof_approved"; orderId: string; version: number }
  | { type: "changes_requested"; orderId: string; version: number; note: string }
  | { type: "repeat_in_production"; orderId: string; fromOrder: string }
  | { type: "status_changed"; orderId: string; to: OrderStatus; note?: string };

interface Mail {
  to: string;
  subject: string;
  heading: string;
  lines: string[];
  cta?: { label: string; href: string };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function html(m: Mail): string {
  const body = m.lines.map((l) => `<p style="margin:0 0 12px;line-height:1.5">${esc(l)}</p>`).join("");
  const cta = m.cta
    ? `<p style="margin:24px 0"><a href="${m.cta.href}" style="background:#ff5a1f;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">${esc(m.cta.label)}</a></p>`
    : "";
  return `<div style="background:#f6f5f2;padding:32px 16px;font-family:Inter,Arial,sans-serif;color:#141414">
  <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #dedbd4;border-radius:16px;padding:28px">
    <p style="margin:0 0 20px;font-weight:700;letter-spacing:.12em;font-size:12px">DIGITAL HEROES</p>
    <h1 style="margin:0 0 16px;font-size:22px">${esc(m.heading)}</h1>${body}${cta}
    <p style="margin:24px 0 0;color:#6b6b6b;font-size:12px">You are receiving this because you placed an order with Digital Heroes.</p>
  </div></div>`;
}

async function send(m: Mail) {
  const key = process.env.RESEND_API_KEY;
  if (!key || key === "re_") {
    console.info(`[email skipped: no RESEND_API_KEY] to=${m.to} subject="${m.subject}"`);
    return;
  }
  const from = process.env.EMAIL_FROM || "Digital Heroes <onboarding@resend.dev>";
  const { error } = await new Resend(key).emails.send({ from, to: m.to, subject: m.subject, html: html(m) });
  if (error) console.error(`[email failed] ${m.subject}: ${error.message}`);
}

export async function notify(n: Notice): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: order } = await admin.from("orders").select("order_number, user_id").eq("id", n.orderId).single();
    if (!order) return;
    const { data: profile } = await admin.from("profiles").select("email, full_name").eq("id", order.user_id).single();
    let email = profile?.email as string | null | undefined;
    if (!email) email = (await admin.auth.admin.getUserById(order.user_id)).data.user?.email;
    const base = siteUrl();
    const orderLink = `${base}/dashboard/orders/${n.orderId}`;
    const staffLink = `${base}/admin/orders/${n.orderId}`;
    const staff = process.env.ADMIN_NOTIFY_EMAIL;
    const num = order.order_number as string;
    const hi = profile?.full_name ? `Hi ${profile.full_name},` : "Hi,";
    const mails: Mail[] = [];

    switch (n.type) {
      case "order_confirmed":
        if (email)
          mails.push({
            to: email,
            subject: `Order ${num} confirmed`,
            heading: "Payment received. Thank you!",
            lines: [hi, `We've received payment for order ${num}. Your proof is being prepared and you'll get another email when it's ready to approve.`],
            cta: { label: "View your order", href: orderLink },
          });
        break;
      case "proof_ready":
        if (email)
          mails.push({
            to: email,
            subject: `Proof v${n.version} ready for ${num}`,
            heading: `Your proof (v${n.version}) is ready`,
            lines: [hi, "Please check spelling, layout and colours, then approve it or request changes. Nothing is printed until you approve."],
            cta: { label: "Review proof", href: orderLink },
          });
        break;
      case "proof_approved":
        if (email)
          mails.push({
            to: email,
            subject: `${num} is in production`,
            heading: "Proof approved, we're printing",
            lines: [hi, `You approved proof v${n.version}. Order ${num} is now in production.`],
            cta: { label: "Track your order", href: orderLink },
          });
        if (staff)
          mails.push({ to: staff, subject: `[Studio] ${num} approved (v${n.version})`, heading: "Proof approved", lines: [`Print files for ${num} are unlocked.`], cta: { label: "Open job", href: staffLink } });
        break;
      case "changes_requested":
        if (staff)
          mails.push({
            to: staff,
            subject: `[Studio] Changes requested on ${num}`,
            heading: `Changes requested on proof v${n.version}`,
            lines: [`Customer note: "${n.note}"`],
            cta: { label: "Open job", href: staffLink },
          });
        break;
      case "repeat_in_production":
        if (email)
          mails.push({
            to: email,
            subject: `Repeat order ${num} confirmed`,
            heading: "Repeat order straight to production",
            lines: [hi, `Order ${num} reuses the artwork you approved on ${n.fromOrder}, so it has gone straight to production.`],
            cta: { label: "Track your order", href: orderLink },
          });
        break;
      case "status_changed":
        if (email)
          mails.push({
            to: email,
            subject: n.to === "completed" ? `${num} is complete` : `${num}: ${STATUS_LABELS[n.to]}`,
            heading: n.to === "completed" ? "Your order is complete" : `Order update: ${STATUS_LABELS[n.to]}`,
            lines: [hi, n.to === "completed" ? `Order ${num} is finished. Thanks for printing with us! You can reorder it in one click from your dashboard.` : `Order ${num} moved to ${STATUS_LABELS[n.to]}.`, ...(n.note ? [`Note from the studio: ${n.note}`] : [])],
            cta: { label: "View order", href: orderLink },
          });
        break;
    }
    await Promise.all(mails.map(send));
  } catch (e) {
    console.error("[email] notify failed", e);
  }
}
