import { useEffect, useState } from "react";
import type { ApiClient } from "../../api/client";

/**
 * The type a source's own file was stored as, asked of the file itself
 * (its bytes are left unread). Undefined while asking, when `sourceId` is
 * undefined (nothing to ask), and when the file has none.
 */
export function useFileType(client: ApiClient, sourceId: string | undefined): string | undefined {
  const [found, setFound] = useState<{ id: string; type: string | undefined }>();
  useEffect(() => {
    if (!sourceId) return;
    let live = true;
    void client.sourceFileType(sourceId).then((type) => {
      if (live) setFound({ id: sourceId, type });
    });
    return () => {
      live = false;
    };
  }, [client, sourceId]);
  return found && found.id === sourceId ? found.type : undefined;
}
