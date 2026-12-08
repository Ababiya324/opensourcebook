# How cite-checking works

A cite says "this came from here". Open Sourcebook checks that the words a cite quotes really are in your source, before you see it. This page says exactly what that check does, what happens when a cite fails it, how to ask your agent whether a quote supports its sentence in a chat answer, and what is not checked.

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
| Flashcards, quiz, guide, audio | A card, question, point or part with a failing quote is not accepted until it is fixed. The whole thing is checked again at the end and gets one more round to fix it. If a cite still fails, it is not made, and the item says why. |
| Video | A scene's cites are optional. A failing cite is left out and the scene stays. The finished video is checked once more, and a video with a cite that fails is not kept. |

## Does the quote support the sentence?

A real quote can sit next to a sentence it does not back up. There is a second check for that, in chat answers and in flashcards, quizzes, guides and audio. It is off unless you ask for it. In the chat you can ask for it in one of two ways:

- **After an answer, when you ask.** Under a finished answer, press **Check the cites**. The answer stays as it is and the marks arrive when the check is done.
- **Before every answer.** Turn on **Check that cites support what they say** in Settings › What makes what. It is off by default. Your agent's answer is checked before you see it, and your agent gets one go at fixing what was flagged. Answers take longer.

Either way, Open Sourcebook starts a fresh turn of your own agent. That turn has no tools and does not see your chat. It gets only a list: each cited sentence, the words it quotes, the whole passage they come from, and the text just before and after that passage, for context. For each one your agent says whether the passage backs up the sentence, with a one-line reason.

It is told to flag only what it is sure of. It flags a cite as partly supporting the sentence only when a specific part of the sentence is not in the passage, or a condition the passage makes was left out. It flags a cite as not supporting the sentence only when the passage clearly does not say it, or says the opposite. A paraphrase, a summary, a unit conversion or simple arithmetic from the passage counts as supported. Only what the sentence says the passage says is judged: words about what your sources do not cover ("the sources do not explain this in detail") and framing such as "according to your notes" are not checked against the passage. When it is unsure, or gives no concrete reason, the cite counts as supported.

| What your agent said | What you see on the cite |
|---|---|
| Supports | Nothing new |
| Partly supports | A small **~** on the number; point at it or press it to read why |
| May not support | A small **!** on the number, with the reason |
| No verdict it could read | The cite says your agent couldn't judge it |

**When you press Check the cites**, nothing in the answer is deleted or rewritten. If your agent's checking turn fails, the answer says so and you can try again.

**With the switch on**, the check is one more step while your agent writes ("Checking the cites"). Until it is done you see only the steps; the answer appears once, already checked. A flagged cite goes back to the agent once, with the reason, the same way a quote that is not word for word does. It is told the flag is another reader's opinion: if the passage does say it, it keeps the sentence and the cite as they are, and never weakens or drops a correct claim to clear a flag. Otherwise it can say only what the passage says, cite a passage that does say it, or move the line into the part marked not from your sources. It is not judged again after that: a cite it left as it was keeps its mark, and one it changed has none. If it fixed any, the answer says so in one quiet line, such as "2 cites were fixed after checking." If the checking turn fails, times out or is stopped, you get the answer exactly as you would with the switch off, with a note that the check failed and Try again. An answer your agent writes in several parts is checked after it is done instead.

The same switch checks what your agent makes:

| Where | What happens with the switch on |
|---|---|
| Flashcards, quiz, guide, audio | When the item is checked as a whole at the end, the same fresh turn judges each cite that quotes words. A cite judged partly or may not is told to the maker, with the reason, in the one round it already gets to fix things. It is told the same as in the chat: the flag is another reader's opinion, and a line the passage does support stays as it is. Otherwise it can change the wording, cite a passage that does say it, or make the line its own words without the cite. It is never refused for this, and gets no extra round. What is still marked afterwards shows on the cite the same way as in the chat. A cite the maker changed in that round is not judged again, so it has no mark. |
| Video | Not checked this way yet. |

If your agent's checking turn fails, the item is made as it would be with the switch off, and nothing is marked.

Keep in mind:

- **It is your agent's judgement, and it can be wrong.** It reads the passage the way it reads anything; a mark is a reason to look, not a ruling.
- **It costs a turn.** Each check is one more turn of your agent: it takes time and uses your plan or key, like any reply. With the switch on, a flagged answer or item also takes one more turn of the agent that wrote it.
- **Only cites that quote words, and not in videos.** A cite with no quote has nothing to judge, and videos do not get this check yet.

## What is not checked

The word-for-word check is a text match. It proves the quoted words are in your source. It does not prove the claim is right, and the support check above does not either.

- **Whether the passage supports the claim, unless you check it.** A real quote can sit next to a claim it does not back up. The support check above asks your agent, and your agent can be wrong.
- **Whether your source is right.** Both checks compare the answer with your source. If the source itself is wrong or out of date, a cite can pass both.
- **Whether it is the best passage.** The agent cites what its search found. A passage elsewhere in your sources may say it better, or say something different.
- **The agent's own wording.** Summaries, explanations, worked maths and conversions are the agent's. If the source says "1/4" and the answer says "25%" with "1/4" as its quote, the cite passes. Whether 25% is right is not checked.
- **Parts with no cite.** Background the agent adds is shown as not from your sources, and is not checked at all.
- **Flashcards without a quote.** A card may point at a passage without quoting it. That points you to the right passage, but there are no words to check.

- **A video's narration.** Only a scene's cites are checked, and a scene may have none. The **Reviewed by** viewer that watches a finished video does not see your sources: its notes are about whether the video is clear, not whether it is true to them.

One thing helps a little beyond the text match. In flashcards, guides and audio, a number or a bold key term that appears in none of the item's passages is pointed out to the agent while it writes, so it can cite the passage that says it or mark it as its own. The card, point or part is kept either way.

So a cite you can press is your source's real words, at the right spot. Whether it means what the answer says it means is yours to judge: press it and read. In the chat, **Check the cites** gives you a second opinion from your agent.
