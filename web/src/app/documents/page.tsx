import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listDocuments, listDomains } from "@/lib/documents/queries";

export const metadata = { title: "Документы — AI Legal Agent" };

interface Props {
  searchParams: Promise<{ page?: string; domain?: string }>;
}

export default async function DocumentsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const domainSlug = sp.domain ?? undefined;

  const [{ items, total, pageSize }, allDomains] = await Promise.all([
    listDocuments({ page, pageSize: 20, domainSlug }),
    listDomains(),
  ]);

  const totalPages = Math.ceil(total / pageSize);
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  function pageUrl(p: number) {
    const params = new URLSearchParams();
    if (p > 1) params.set("page", String(p));
    if (domainSlug) params.set("domain", domainSlug);
    const q = params.toString();
    return `/documents${q ? `?${q}` : ""}`;
  }

  function domainUrl(slug?: string) {
    const params = new URLSearchParams();
    if (slug) params.set("domain", slug);
    return `/documents${params.toString() ? `?${params.toString()}` : ""}`;
  }

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-4 py-8">
        {/* Заголовок */}
        <div className="mb-6">
          <h1 className="text-3xl font-bold tracking-tight">Нормативные документы</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            База законодательства Республики Беларусь
          </p>
        </div>

        {/* Фильтр по доменам */}
        {allDomains.length > 0 && (
          <div className="mb-6 flex flex-wrap gap-2">
            <Link href={domainUrl()}>
              <Badge variant={!domainSlug ? "default" : "outline"}>
                Все
              </Badge>
            </Link>
            {allDomains.map((d) => (
              <Link key={d.slug} href={domainUrl(d.slug)}>
                <Badge variant={domainSlug === d.slug ? "default" : "outline"}>
                  {d.name}
                </Badge>
              </Link>
            ))}
          </div>
        )}

        {/* Счётчик */}
        <p className="mb-4 text-sm text-muted-foreground">
          {total === 0
            ? "Документы не найдены"
            : `Найдено документов: ${total}`}
        </p>

        {/* Список документов */}
        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed p-12 text-center text-muted-foreground">
            <p className="text-lg font-medium">База документов пуста</p>
            <p className="mt-1 text-sm">Документы ещё не загружены</p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((doc) => (
              <Link
                key={doc.id}
                href={`/documents/${doc.id}`}
                className="group block rounded-xl border bg-card px-5 py-4 transition-colors hover:bg-accent"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug group-hover:text-accent-foreground">
                      {doc.name}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="font-mono">{doc.regnum}</span>
                      {doc.adoptionDate && (
                        <>
                          <span>·</span>
                          <span>{doc.adoptionDate}</span>
                        </>
                      )}
                      {doc.docNumber && (
                        <>
                          <span>·</span>
                          <span>№ {doc.docNumber}</span>
                        </>
                      )}
                      <span>·</span>
                      {doc.repealed ? (
                        <Badge variant="destructive" className="text-xs">
                          Отменён
                        </Badge>
                      ) : doc.hasCurrentVersion ? (
                        doc.currentInForceFrom ? (
                          <span>Действует с {doc.currentInForceFrom}</span>
                        ) : (
                          <Badge variant="secondary" className="text-xs">
                            Действует
                          </Badge>
                        )
                      ) : (
                        <Badge variant="outline" className="text-xs">
                          Нет действующей редакции
                        </Badge>
                      )}
                    </div>
                    {doc.domains.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {doc.domains.map((d) => (
                          <Badge key={d.slug} variant="secondary" className="text-xs">
                            {d.name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="mt-0.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5">
                    →
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}

        {/* Пагинация */}
        {totalPages > 1 && (
          <div className="mt-8 flex items-center justify-between gap-4">
            <Button variant="outline" size="sm" disabled={!hasPrev} asChild={hasPrev}>
              {hasPrev ? (
                <Link href={pageUrl(page - 1)}>← Предыдущая</Link>
              ) : (
                <span>← Предыдущая</span>
              )}
            </Button>
            <span className="text-sm text-muted-foreground">
              Стр. {page} из {totalPages}
            </span>
            <Button variant="outline" size="sm" disabled={!hasNext} asChild={hasNext}>
              {hasNext ? (
                <Link href={pageUrl(page + 1)}>Следующая →</Link>
              ) : (
                <span>Следующая →</span>
              )}
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}
