import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { WhatCanIAdd } from "./WhatCanIAdd";

test("stacked, it opens to the four group names, each opening its own list, one at a time", async () => {
  render(<WhatCanIAdd stacked />);
  await userEvent.click(screen.getByRole("button", { name: "What can I add?" }));
  const names = ["Documents & books", "Notes & chats", "Papers & code", "Web & media"];
  for (const name of names) expect(screen.getByRole("button", { name })).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText(/GitHub repos/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Papers & code" }));
  expect(screen.getByText(/GitHub repos/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Web & media" }));
  expect(screen.queryByText(/GitHub repos/)).toBeNull();
  expect(screen.getByText(/podcasts, RSS/)).toBeInTheDocument();
});
