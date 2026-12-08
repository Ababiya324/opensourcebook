import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ApiClient } from "../api/client";
import type { PlanVideos as Videos } from "../api/types";
import { Ctx } from "../app/context";
import { PlanVideos } from "./PlanVideos";

function show(videos: Videos) {
  const client = { planVideos: async () => videos, planVideosUrl: (id: string) => `/api/v1/plans/${id}/videos/zip` } as Partial<ApiClient> as ApiClient;
  return render(
    <Ctx.Provider value={{ client, formats: [], edgeKinds: [], refreshInbox: () => undefined }}>
      <PlanVideos planId="p1" made={3} />
    </Ctx.Provider>,
  );
}

const one = (n: number) => ({ itemId: `i${n}`, outputId: `o${n}`, title: `Video ${n}`, fileName: `Video ${n}.mp4` });

describe("a plan's videos in one zip", () => {
  it("says how many are included, with no not-finished part when all are", async () => {
    show({ fileName: "Tides.zip", total: 2, notFinished: 0, included: [one(1), one(2)] });
    expect(await screen.findByText("2 of 2 videos included")).toBeInTheDocument();
  });

  it("names a single video as one", async () => {
    show({ fileName: "Tides.zip", total: 1, notFinished: 0, included: [one(1)] });
    expect(await screen.findByText("1 of 1 video included")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download the video" })).toBeInTheDocument();
  });

  it("offers one download named after the plan", async () => {
    show({ fileName: "Tides.zip", total: 5, notFinished: 2, included: [one(1), one(2), one(3)] });
    const link = await screen.findByRole("link", { name: "Download all videos" });
    expect(link).toHaveAttribute("href", "/api/v1/plans/p1/videos/zip");
    expect(link).toHaveAttribute("download", "Tides.zip");
    expect(screen.getByText("3 of 5 videos included; 2 not finished")).toBeInTheDocument();
  });

  it("offers nothing to download before a video is finished", async () => {
    show({ fileName: "Tides.zip", total: 2, notFinished: 2, included: [] });
    expect(await screen.findByText("No video in this plan is finished yet.")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
