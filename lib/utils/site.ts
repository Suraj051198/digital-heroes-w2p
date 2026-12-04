/** Absolute base URL for links in emails and Stripe redirects. */
export function siteUrl(originHeader?: string | null): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || originHeader || "http://localhost:3000").replace(/\/$/, "");
}
