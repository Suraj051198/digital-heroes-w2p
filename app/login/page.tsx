import SiteHeader from "@/components/SiteHeader";
import LoginForm from "./LoginForm";

export const metadata = { title: "Sign in · Digital Heroes" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = "" } = await searchParams;
  return (
    <>
      <SiteHeader />
      <main className="px-4 pb-16 pt-6">
        <h1 className="mb-6 text-center font-display text-3xl">Welcome back</h1>
        <LoginForm next={next} />
      </main>
    </>
  );
}
