import { useToast } from "@/components/admin/toast-provider";
import {
  useDownloadExportMutation,
  type ExportRequest,
} from "@/features/data-export/data-export-api";
import { getErrorMessage } from "@/lib/api-error";
import { saveFile } from "@/store/api/file-response";

export function useExport() {
  const { showToast } = useToast();
  const [downloadExport, { isLoading }] = useDownloadExportMutation();

  /** True once the file is saved. */
  async function save(request: ExportRequest, fallbackName: string) {
    try {
      const file = await downloadExport(request).unwrap();
      saveFile(file, fallbackName);
      return true;
    } catch (error) {
      showToast(getErrorMessage(error, "Unable to export the data."), "error");
      return false;
    }
  }

  return { isLoading, save };
}
