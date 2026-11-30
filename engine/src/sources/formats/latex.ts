/** Reads text without executing TeX, macros, shell commands or external files. */
export function readLatex(raw: string): { text: string; limitations: string[] } {
  const limitations: string[] = [];
  let text = raw.replace(/(^|[^\\])%[^\n]*/g, "$1");
  const document = /\\begin\{document\}([\s\S]*?)\\end\{document\}/.exec(text);
  const title = /\\title(?:\[[^\]]*\])?\{([^{}]*)\}/.exec(text)?.[1];
  if (document) text = document[1];
  const math: string[] = [];
  const literal: string[] = [];
  text = text.replace(/\\begin\{(?:verbatim|lstlisting)\}([\s\S]*?)\\end\{(?:verbatim|lstlisting)\}/g, (_, body: string) => `\n\nLITERALTOKEN${literal.push(body) - 1}ENDTOKEN\n\n`);
  text = text.replace(/\$\$[\s\S]*?\$\$|(?<!\\)\$(?:\\.|[^$])*?\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\\begin\{(equation\*?|align\*?|gather\*?|displaymath)\}[\s\S]*?\\end\{\1\}/g, (value) => `MATHTOKEN${math.push(value) - 1}ENDTOKEN`);
  text = text.replace(/\\(?:input|include)\s*\{([^}]+)\}/g, (_, name: string) => {
    limitations.push(`The included file ${name} was not supplied with this source.`);
    return "";
  });
  text = text.replace(/\\(?:label|cite\w*|bibliography|bibliographystyle|includegraphics)(?:\[[^\]]*\])?\{[^}]*\}/g, "");
  text = text.replace(/\\(?:chapter|(?:sub)*section|paragraph)\*?(?:\[[^\]]*\])?\{/g, "\n\n# {");
  text = text.replace(/\\begin\{(?:itemize|enumerate|description)\}/g, "\n").replace(/\\item(?:\[([^\]]*)\])?/g, (_, label: string) => `\n- ${label ? `${label}: ` : ""}`);
  text = text.replace(/\\(?:begin|end)\{[^}]*\}(?:\[[^\]]*\])?/g, "\n");
  text = text.replace(/\\(?:href)\{[^}]*\}\{/g, "{").replace(/\\(?:url)\{/g, "{");
  const escaped: string[] = [];
  text = text.replace(/\\([%$&#_{}])/g, (_, char: string) => `ESCAPETOKEN${escaped.push(char) - 1}ENDTOKEN`);
  text = text.replace(/\\(?:par|newline|linebreak)\b|\\\\/g, "\n").replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?\s*/g, "");
  text = text.replace(/[{}]/g, "").replace(/~/g, " ").replace(/\\[,;:! ]/g, " ");
  text = text.replace(/ESCAPETOKEN(\d+)ENDTOKEN/g, (_, index: string) => escaped[Number(index)]);
  text = text.replace(/MATHTOKEN(\d+)ENDTOKEN/g, (_, index: string) => math[Number(index)]);
  text = text.replace(/LITERALTOKEN(\d+)ENDTOKEN/g, (_, index: string) => literal[Number(index)]);
  text = [title ? `# ${title}` : "", text].filter(Boolean).join("\n\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) throw new Error("No readable LaTeX text was found.");
  return { text, limitations: [...new Set(limitations)] };
}
