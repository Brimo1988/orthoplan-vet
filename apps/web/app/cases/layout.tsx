import { CasesShell } from "@/components/cases/cases-shell";

export default function CasesLayout({ children }: { children: React.ReactNode }) {
  return <CasesShell>{children}</CasesShell>;
}
