import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { LANGUAGES, language, setLanguage, t, useLanguage } from "../strings";
import { LanguageChoice } from "./LanguageChoice";

function Words() {
  useLanguage();
  return <p>{t("appearanceSettings.theme")}</p>;
}

describe("LanguageChoice", () => {
  afterEach(() => {
    act(() => setLanguage("en"));
    delete LANGUAGES.test;
  });

  it("is not shown while English is the only language", () => {
    // Real translations (fr, pt-BR, ...) are registered in LANGUAGES; hide them for this test.
    const others = Object.entries(LANGUAGES).filter(([code]) => code !== "en");
    for (const [code] of others) delete LANGUAGES[code];
    try {
      const { container } = render(<LanguageChoice />);
      expect(container).toBeEmptyDOMElement();
    } finally {
      for (const [code, entry] of others) LANGUAGES[code] = entry;
    }
  });

  it("lists every language by its own name and switches at once", async () => {
    LANGUAGES.test = { name: "Testish", strings: { appearanceSettings: { theme: "Thème" } } };
    render(
      <>
        <LanguageChoice />
        <Words />
      </>,
    );
    const pick = screen.getByLabelText("Language");
    expect(screen.getByRole("option", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Testish" })).toBeInTheDocument();
    expect(screen.getByText("Theme")).toBeInTheDocument();
    await userEvent.selectOptions(pick, "test");
    expect(language()).toBe("test");
    expect(screen.getByText("Thème")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("test");
  });
});
