import { useState } from "react";
import type { ViewerProps } from "./types";
import { t } from "../../strings";

/** An uploaded picture above the text read from it; a click opens it full size. */
export function ImageViewer({ source, fileUrl }: ViewerProps) {
  const [broken, setBroken] = useState(false);
  if (!fileUrl || broken) return null;
  return (
    <a className="vw-image" href={fileUrl} target="_blank" rel="noreferrer" title={t("sourceViewer.openFullSize")}>
      <img src={fileUrl} alt={source.title} onError={() => setBroken(true)} />
    </a>
  );
}
