import AdminNav from "@/components/admin/AdminNav";
import SiteHeader from "@/components/SiteHeader";
import { requireAdmin } from "@/lib/auth/roles";

export const metadata = { title: "Production console · Digital Heroes" };

/** Every /admin page: middleware checks the role, and so does this layout (and each action). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <>
      <SiteHeader />
      <div className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-steel">Production console</p>
          <AdminNav />
        </div>
        {children}
      </div>
    </>
  );
}
