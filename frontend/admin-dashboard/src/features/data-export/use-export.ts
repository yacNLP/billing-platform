"use client";

import { useI18n } from "@/i18n/i18n";
import { useToast } from "@/components/admin/toast-provider";
import {
  useDownloadExportMutation,
  type ExportRequest,
} from "@/features/data-export/data-export-api";
import { saveFile } from "@/store/api/file-response";

export function useExport() {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const [downloadExport, { isLoading }] = useDownloadExportMutation();

  /** True once the file is saved. */
  async function save(request: ExportRequest, fallbackName: string) {
    try {
      const file = await downloadExport(request).unwrap();
      saveFile(file, fallbackName);
      return true;
    } catch (error) {
      showToast(
        getErrorMessage(error, t("Unable to export the data.")),
        "error",
      );
      return false;
    }
  }

  return { isLoading, save };
}
