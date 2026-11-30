/**
 * "Update and restart", in a process of its own: started by the running launcher (cli/updates.ts), which the update
 * stops, so this one outlives it. It is handed the job as one JSON argument and writes what it did to its log.
 */
import { runJob, type UpdateJob } from "./updates.ts";

const job = JSON.parse(process.argv[2] ?? "{}") as UpdateJob;
const stamp = () => new Date().toISOString();
console.log(`--- ${stamp()}  Update and restart (${job.kind}) in ${job.root}`);
const done = await runJob(job);
console.log(`${stamp()}  ${done.ok ? "" : "did not finish: "}${done.message}`);
process.exitCode = done.ok ? 0 : 1;
