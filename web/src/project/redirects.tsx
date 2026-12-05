import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { useApi } from "../app/context";
import { LoadState } from "../app/Status";
import { useLoad } from "../app/useLoad";
import { SourceReader } from "./SourceReader";
import { SPOT_PARAMS, readSpot } from "./spot";
import "./project.css";
import { t } from "../strings";

/** A plan lives in its project's chat; an old plan link opens it there. */
export function PlanLink() {
  const { id = "" } = useParams();
  const client = useApi();
  const plan = useLoad(() => client.getPlan(id), [client, id]);
  if (plan.data) return <Navigate replace to={`/projects/${plan.data.plan.projectId}?plan=${id}`} />;
  return <LoadState loading={plan.loading} error={plan.error} what={t("projectRedirects.thisPlan")} onRetry={() => void plan.reload()} />;
}

/**
 * A source in a project opens beside that project's chat; one in the Inbox,
 * or one asked for on a page of its own (`?full=1`, the reader's expand
 * button), opens here, filling the page, with Sources going back to its
 * project.
 */
export function SourcePage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const client = useApi();
  const detail = useLoad(() => client.getSource(id), [client, id]);
  if (!detail.data) return <LoadState loading={detail.loading} error={detail.error} what={t("projectRedirects.thisSource")} onRetry={() => void detail.reload()} />;
  const pid = detail.data.source.projectId;
  // A cite's spot (`at`, `quote`, its page or moment) goes along, so the passage opens marked.
  const spot = new URLSearchParams();
  for (const name of SPOT_PARAMS) {
    const value = params.get(name);
    if (value) spot.set(name, value);
  }
  const inProject = pid ? `/projects/${pid}?source=${id}${spot.size ? `&${spot}` : ""}` : undefined;
  const full = params.get("full") === "1";
  if (inProject && !full) return <Navigate replace to={inProject} />;
  const at = readSpot(params);
  return (
    <div className={`lonereader${full ? " full" : ""}`}>
      <SourceReader sourceId={id} views={[]} full={full || !inProject} {...(inProject ? { onClose: () => navigate(inProject) } : {})} {...(at ? { spot: at } : {})} />
    </div>
  );
}
