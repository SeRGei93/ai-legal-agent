import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { getDocumentView } from "@/lib/documents/queries";
import {
  DocumentViewer,
  VersionStatusBadge,
} from "@/components/documents/document-viewer";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string }>;
}

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const view = await getDocumentView(Number(id));
  return {
    title: view ? `${view.doc.name} — AI Legal Agent` : "Документ не найден",
  };
}

export default async function DocumentPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { v } = await searchParams;
  const docId = Number(id);
  if (isNaN(docId)) notFound();

  const versionId = v ? Number(v) : undefined;
  const view = await getDocumentView(
    docId,
    versionId && !isNaN(versionId) ? versionId : undefined,
  );
  if (!view) notFound();

  const { doc, version, versions, fullText, chunks } = view;

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-4 py-8">
        {/* Хлебные крошки */}
        <nav className="mb-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Link href="/documents" className="hover:text-foreground">
            Документы
          </Link>
          <span>/</span>
          <span className="text-foreground">{doc.regnum}</span>
        </nav>

        {/* Шапка документа */}
        <header className="mb-6">
          <h1 className="text-2xl font-bold leading-snug">{doc.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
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
            {(doc.repealed || version) && (
              <>
                <span>·</span>
                <VersionStatusBadge
                  status={version?.status}
                  inForceFrom={version?.inForceFrom ?? null}
                  inForceTo={version?.inForceTo ?? null}
                  repealed={doc.repealed}
                />
              </>
            )}
          </div>
          {doc.domains.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {doc.domains.map((d) => (
                <Link key={d.slug} href={`/documents?domain=${d.slug}`}>
                  <Badge variant="secondary">{d.name}</Badge>
                </Link>
              ))}
            </div>
          )}
        </header>

        {/* Текст документа целиком + оглавление */}
        {fullText.trim().length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
            <p>Текст документа ещё не загружен</p>
          </div>
        ) : (
          <DocumentViewer
            fullText={fullText}
            chunks={chunks}
            documentId={doc.id}
            versions={versions}
            selectedVersionId={version?.versionId ?? null}
          />
        )}
      </div>
    </main>
  );
}
