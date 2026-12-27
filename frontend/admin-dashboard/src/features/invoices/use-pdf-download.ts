import { useToast } from "@/components/admin/toast-provider";
import { useDownloadPdfMutation } from "@/features/invoices/invoices-api";

/** Saves a PDF of the API under a name. */
export function usePdfDownload() {
  const { showToast } = useToast();
  const [downloadPdf, { isLoading }] = useDownloadPdfMutation();

  async function download(path: string, name: string) {
    try {
      const url = await downloadPdf(path).unwrap();
      const link = document.createElement("a");
      link.href = url;
      link.download = `${name}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      showToast("Unable to download the PDF.", "error");
    }
  }

  return { download, isLoading };
}
