import { useEffect, useState } from "react";
import type { ProjectPicture } from "../api/types";
import { mediaUrl } from "../player/media";
import { goodPicture } from "../screens/projectFace";

/**
 * The first good picture among a project's source pictures (projectFace.ts, goodPicture), shown to fill its box. Each
 * is measured as it loads, in order; one whose size is already known and too small is never loaded. Nothing shows
 * when none is good, and the box keeps its own plain face.
 */
export function SourcePicture({ pictures }: { pictures: readonly ProjectPicture[] }) {
  const [chosen, setChosen] = useState<string>();
  const key = pictures.map((p) => p.url).join(" ");

  useEffect(() => {
    let stopped = false;
    const tries = pictures.filter((p) => !(p.width && p.height) || goodPicture(p.width, p.height));
    void (async () => {
      for (const picture of tries) {
        const url = mediaUrl(picture.url);
        if (!url) continue;
        const size = await measure(url);
        if (stopped) return;
        if (size && goodPicture(size.width, size.height)) return setChosen(url);
      }
    })();
    return () => {
      stopped = true;
    };
    // The list is compared by its addresses: a new array of the same pictures is the same list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return chosen ? <img className="srcpic" src={chosen} alt="" /> : null;
}

/** A picture's own size once it has loaded, or nothing when it does not load. */
function measure(url: string): Promise<{ width: number; height: number } | undefined> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve(undefined);
    image.src = url;
  });
}
