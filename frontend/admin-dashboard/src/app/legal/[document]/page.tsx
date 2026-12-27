import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LEGAL_DOCUMENTS } from "@/features/legal/documents";
import { LegalPage } from "@/features/legal/legal-page";

type LegalProps = { params: Promise<{ document: string }> };

const find = async ({ params }: LegalProps) => {
  const { document: slug } = await params;

  return LEGAL_DOCUMENTS.find((each) => each.slug === slug);
};

export async function generateMetadata(props: LegalProps): Promise<Metadata> {
  const document = await find(props);

  return {
    title: document ? `${document.title} · RevenueOps` : "RevenueOps",
    // Drafts.
    robots: { index: false },
  };
}

export default async function LegalDocumentPage(props: LegalProps) {
  const document = await find(props);

  if (!document) {
    notFound();
  }

  return <LegalPage slug={document.slug} />;
}
