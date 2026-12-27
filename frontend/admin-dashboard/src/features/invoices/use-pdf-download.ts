"use client";

import { useI18n } from "@/i18n/i18n";
import { useToast } from "@/components/admin/toast-provider";
import { useDownloadPdfMutation } from "@/features/invoices/invoices-api";
import { saveFile } from "@/store/api/file-response";

/** Saves a PDF of the API under a name. */
export function usePdfDownload() {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [downloadPdf, { isLoading }] = useDownloadPdfMutation();

  async function download(path: string, name: string) {
    try {
      const { url } = await downloadPdf(path).unwrap();
      saveFile({ url, name: `${name}.pdf` }, "document.pdf");
    } catch {
      showToast(t("Unable to download the PDF."), "error");
    }
  }

  return { download, isLoading };
}
