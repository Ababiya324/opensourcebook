# Translating the app

Every word the web app shows is in one file, [`web/src/strings/en.ts`](../web/src/strings/en.ts). A new language is a copy of that file with the words translated, and one line that turns it on. You do not need to know how the app is built.

## Add a language

1. **Copy the English file.** Copy `web/src/strings/en.ts` to a file named after your language's code, in the same folder: `fr.ts` for French, `es.ts` for Spanish, `pt-BR.ts` for Brazilian Portuguese.
2. **Change its first line.** At the top of your copy, change `export const en = {` to these two lines (with your code in place of `fr`):

   ```ts
   import type { Translation } from "./index";
   export const fr: Translation = {
   ```

3. **Translate the words.** Each line looks like `addSources: "Add sources",`. Translate only the words in quotes, never the name before the colon. Keep these as they are:
   - `{name}` and anything else in curly brackets: the app puts a name or a number there.
   - A space at the start or end of the words: the app joins that piece to the next one.
   - Lines ending in `One` and `Many` are the same words for one thing and for several (`sourceOne`, `sourceMany`). Translate both.

   The line above each section says where on screen it shows. You do not have to finish: a line you leave out shows in English.
4. **Turn it on.** In [`web/src/strings/index.ts`](../web/src/strings/index.ts), import your file and add one line to `LANGUAGES`:

   ```ts
   import { fr } from "./fr";
   // ...
   export const LANGUAGES: Record<string, { name: string; strings: Translation }> = {
     en: { name: "English", strings: en },
     fr: { name: "Français", strings: fr },
   };
   ```

5. **See it.** Once there is more than one language, Settings › Appearance has a Language list, each language shown by its own name. Pick yours and the app changes at once, and remembers it on that computer or phone. Until you pick, the app shows the language the browser asks for when it has it, and English otherwise.
6. **Send it.** Open a pull request with the two files. If you have never done that, open an issue with your file attached, and it will be added for you.

## Fixing a translation

Change the words in that language's file. If an English line is wrong, say so in an issue: the English words are the source for every language.

## What is not in the file

The app's words are. Words that come from elsewhere are not: the names and descriptions of styles, makers and voices, what your agent writes, and what Open Sourcebook makes from your sources (those follow the language of your sources and your request).
