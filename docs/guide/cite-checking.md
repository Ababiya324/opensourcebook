# How cite-checking works

A cite says "this came from here". Open Sourcebook checks that the words a cite quotes really are in your source, before you see it. This page says exactly what that check does, what happens when a cite fails it, and what it does not check.

## What is checked

Your sources are cut into passages, pieces of a page or so (about 1,200 characters). Each passage knows where it sits in its source: its page, slide, moment in a recording, spreadsheet cell, or place in the text.

A cite names one passage and quotes a few words from it. The check asks one question: **are these words, in this order, inside that one passage?**

- It looks only in the passage the cite names. Words that are somewhere else in the source, or elsewhere on the same page, do not count.
- The page or moment is not checked on its own. It comes from the passage, so a cite that passes opens the right spot.
- The words are compared as they stand, with a few small things not counted:

| Not counted | So these match |
|---|---|
| Capital letters | "The Model" and "the model" |
| Extra spaces and line breaks | a quote across a line break in a PDF |
| Curly or straight quote marks | ‘it’s’ and 'it's' |
| Kinds of dash and the minus sign | – and — and − and - |

Everything else must be the same: every word, number, comma and spelling. "1/4" does not match "25%", and "colour" does not match "color".

When a quote passes, the spot you see highlighted when you press the cite is widened to the whole sentence or sentences it sits in (up to about 400 characters), still your source's own words.

## When a cite fails

The agent is told which cites failed and why, and gets the chance to fix them: copy the words exactly, cite a passage that does say it, or drop the claim. What happens if it still fails depends on what is being made.

| Where | What happens |
|---|---|
| Chat, answered by your agent | The reply is sent back to the agent, up to two times. If a cite still fails, it is left out of the reply. A part left with no cites shows **not checked against your sources**. The claim itself stays; it is not deleted. |
| Chat, answered with a model API key | The reply is sent back once. If a quote still fails, the cite stays but points at the whole passage, with no words highlighted. |
| Flashcards, quiz, guide, audio | A card, question, point or part with a failing quote is not accepted until it is fixed. The whole thing is checked again at the end and gets one more round to fix it. If a cite still fails, it is not made, and the item says why. |
| Video | A scene's cites are optional. A failing cite is left out and the scene stays. The finished video is checked once more, and a video with a cite that fails is not kept. |

## What is not checked

The check is a text match. It proves the quoted words are in your source. It does not prove the claim is right.

- **Whether the passage supports the claim.** A real quote can sit next to a claim it does not back up.
- **The agent's own wording.** Summaries, explanations, worked maths and conversions are the agent's. If the source says "1/4" and the answer says "25%" with "1/4" as its quote, the cite passes. Whether 25% is right is not checked.
- **Parts with no cite.** Background the agent adds is shown as not from your sources, and is not checked at all.
- **Flashcards without a quote.** A card may point at a passage without quoting it. That points you to the right passage, but there are no words to check.

- **A video's narration.** Only a scene's cites are checked, and a scene may have none. The **Reviewed by** viewer that watches a finished video does not see your sources: its notes are about whether the video is clear, not whether it is true to them.

One thing helps a little beyond the text match. In flashcards, guides and audio, a number or a bold key term that appears in none of the item's passages is pointed out to the agent while it writes, so it can cite the passage that says it or mark it as its own. The card, point or part is kept either way.

So a cite you can press is your source's real words, at the right spot. Whether it means what the answer says it means is yours to judge: press it and read.
