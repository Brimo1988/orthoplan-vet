import { AppHeader } from "@/components/app-header";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <EntitlementBanner />
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 p-4 sm:p-6">{children}</main>
    </div>
  );
}
