"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SampleCases } from "./sample-cases";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useDeferredValue, useState } from "react";
import { ImageIcon, Plus, Search, SlidersHorizontal } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { qk, useRepository } from "@/lib/data/repository-context";
import { useEntitlement } from "@/lib/billing/entitlement-context";
import { SORTS, SPECIES, STATUSES, type CaseQuery } from "@/lib/domain/case";
import { cn } from "@/lib/utils";
import { caseHref } from "@/lib/routes";

export function CaseList() {
  const t = useTranslations();
  const format = useFormatter();
  const repo = useRepository();
  const { canWrite } = useEntitlement();
  const pathname = usePathname();
  const [text, setText] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState<Omit<CaseQuery, "text">>({
    species: "all",
    status: "all",
    sort: "updated_desc",
  });
  const deferredText = useDeferredValue(text);
  const query: CaseQuery = { ...filters, text: deferredText };
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: qk.cases(query),
    queryFn: () => repo.listCases(query),
    placeholderData: (prev) => prev,
  });
  const filtered =
    deferredText !== "" ||
    filters.species !== "all" ||
    filters.status !== "all" ||
    Boolean(filters.from || filters.to);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b border-border p-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">{t("dashboard.title")}</h1>
          {canWrite ? (
            <Link href="/cases/new" className={buttonVariants({ size: "sm" })}>
              <Plus size={16} aria-hidden />
              {t("actions.newCase")}
            </Link>
          ) : (
            <Link
              href="/account/subscription"
              className={buttonVariants({ size: "sm", variant: "secondary" })}
            >
              {t("billing.seePlans")}
            </Link>
          )}
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search
              size={16}
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
            />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("dashboard.search")}
              aria-label={t("dashboard.search")}
              className="pl-8"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            aria-controls="case-filters"
            title={t("dashboard.filters")}
            className={buttonVariants({
              variant: showFilters ? "secondary" : "ghost",
              size: "icon",
            })}
          >
            <SlidersHorizontal size={18} aria-hidden />
            <span className="sr-only">{t("dashboard.filters")}</span>
          </button>
        </div>
        {showFilters && (
          <div id="case-filters" className="grid grid-cols-2 gap-2 text-sm">
            <label className="space-y-1">
              <span className="text-xs text-muted">{t("dashboard.species")}</span>
              <Select
                value={filters.species}
                onChange={(e) =>
                  setFilters({ ...filters, species: e.target.value as CaseQuery["species"] })
                }
              >
                <option value="all">{t("dashboard.all")}</option>
                {SPECIES.map((s) => (
                  <option key={s} value={s}>
                    {t(`species.${s}`)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted">{t("dashboard.status")}</span>
              <Select
                value={filters.status}
                onChange={(e) =>
                  setFilters({ ...filters, status: e.target.value as CaseQuery["status"] })
                }
              >
                <option value="all">{t("dashboard.all")}</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`statuses.${s}`)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted">{t("dashboard.from")}</span>
              <Input
                type="date"
                value={filters.from ?? ""}
                onChange={(e) => setFilters({ ...filters, from: e.target.value || undefined })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted">{t("dashboard.to")}</span>
              <Input
                type="date"
                value={filters.to ?? ""}
                onChange={(e) => setFilters({ ...filters, to: e.target.value || undefined })}
              />
            </label>
            <label className="col-span-2 space-y-1">
              <span className="text-xs text-muted">{t("dashboard.sort")}</span>
              <Select
                value={filters.sort}
                onChange={(e) =>
                  setFilters({ ...filters, sort: e.target.value as CaseQuery["sort"] })
                }
              >
                {SORTS.map((s) => (
                  <option key={s} value={s}>
                    {t(`dashboard.sorts.${s}`)}
                  </option>
                ))}
              </Select>
            </label>
            {filtered && (
              <button
                type="button"
                className="col-span-2 text-left text-xs text-primary hover:underline cursor-pointer"
                onClick={() => {
                  setText("");
                  setFilters({ species: "all", status: "all", sort: filters.sort });
                }}
              >
                {t("dashboard.clear")}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" aria-busy={isLoading}>
        {isError ? (
          <div className="p-4 text-sm">
            <button
              className="text-primary underline cursor-pointer"
              onClick={() => void refetch()}
            >
              {t("actions.retry")}
            </button>
          </div>
        ) : isLoading ? (
          <p className="p-4 text-sm text-muted">{t("actions.loading")}</p>
        ) : data && data.length === 0 ? (
          <>
            <p className="p-4 text-sm text-muted">
              {filtered ? t("dashboard.emptyFiltered") : t("dashboard.empty")}
            </p>
            {/* Téléphone et tablette : le panneau de droite (avec les exemples) est masqué. */}
            {!filtered && (
              <div className="p-4 pt-0 lg:hidden">
                <SampleCases />
              </div>
            )}
          </>
        ) : (
          <>
            <p className="px-3 pt-2 text-xs text-muted" aria-live="polite">
              {t("dashboard.count", { count: data?.length ?? 0 })}
            </p>
            <ul className="divide-y divide-border">
              {data?.map((c) => {
                const active = pathname.startsWith(`/cases/${c.id}`);
                return (
                  <li key={c.id}>
                    <Link
                      href={caseHref(c.id)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex gap-3 px-3 py-2.5 hover:bg-surface-2",
                        active && "bg-surface-2",
                      )}
                    >
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-canvas">
                        {c.coverThumbnail ? (
                          <img
                            src={c.coverThumbnail}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <ImageIcon size={18} aria-hidden className="text-muted" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{c.title}</p>
                        <p className="truncate text-xs text-muted">
                          {t(`species.${c.species}`)}
                          {c.breed ? ` · ${c.breed}` : ""} ·{" "}
                          {t("dashboard.radiographs", { count: c.radiographCount })}
                        </p>
                        <p className="text-xs text-muted">
                          <span className="mr-2 rounded-sm bg-surface-2 px-1.5 py-px">
                            {t(`statuses.${c.status}`)}
                          </span>
                          {format.dateTime(new Date(c.updatedAt), { dateStyle: "medium" })}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
