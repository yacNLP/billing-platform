export type DownloadedFile = {
  /** Of the file in this browser. The caller revokes it. */
  url: string;
  /** Null when the API does not name it. */
  name: string | null;
};

/** Reads a file of the API, or its error. */
export async function readFile(response: Response): Promise<unknown> {
  if (!response.ok) {
    return response.json();
  }

  const name = /filename="([^"]+)"/.exec(
    response.headers.get("content-disposition") ?? "",
  );

  return {
    url: URL.createObjectURL(await response.blob()),
    name: name?.[1] ?? null,
  } satisfies DownloadedFile;
}

export function saveFile({ url, name }: DownloadedFile, fallbackName: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name ?? fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
