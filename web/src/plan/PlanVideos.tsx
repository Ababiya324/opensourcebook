import { useApi } from "../app/context";
import { useLoad } from "../app/useLoad";
import { OUTLINE_BUTTON } from "../design/Buttons";
import { Icon } from "../design/Icon";
import type { PlanVideos as Videos } from "../api/types";
import { t } from "../strings";

/** How many of a plan's videos its zip holds, in words: "3 of 5 videos included; 2 not finished". */
function includedWords(videos: Pick<Videos, "total" | "notFinished" | "included">): string {
  const counted = t(videos.total === 1 ? "planVideos.includedOne" : "planVideos.includedMany", { included: videos.included.length, total: videos.total });
  return videos.notFinished > 0 ? `${counted}; ${t("planVideos.notFinished", { n: videos.notFinished })}` : counted;
}

/**
 * One download for every finished video of a plan, as one zip named after the plan, and how many it holds.
 * `made` is how many of the plan's items have something made, so the counts are read again as more are made.
 */
export function PlanVideos({ planId, made }: { planId: string; made: number }) {
  const client = useApi();
  const videos = useLoad(() => client.planVideos(planId), [client, planId, made]);
  const v = videos.data;
  if (!v || v.total === 0) return null;
  return (
    <div className={`plp-row plp-videos${v.included.length > 0 ? "" : " none"}`}>
      <span className="plp-vtile" aria-hidden="true">
        <Icon name="download" />
      </span>
      <p className="plp-line">{v.included.length > 0 ? includedWords(v) : t("planVideos.noneYet")}</p>
      {v.included.length > 0 && (
        <a className={OUTLINE_BUTTON} href={client.planVideosUrl(planId)} download={v.fileName}>
          <Icon name="download" />
          {t(v.included.length === 1 ? "planVideos.downloadOne" : "planVideos.downloadAll")}
        </a>
      )}
    </div>
  );
}
