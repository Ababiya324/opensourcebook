/** A group-aware RTF text reader; formatting destinations are never shown as body text. */
export function readRtf(raw: string): string {
  if (!/^\s*\{\\rtf\d/.test(raw)) throw new Error("Invalid RTF document.");
  interface State { skip: boolean; uc: number }
  let state: State = { skip: false, uc: 1 };
  const stack: State[] = [];
  let output = "";
  let fallback = 0;
  const emit = (text: string) => {
    if (fallback > 0) { fallback--; return; }
    if (!state.skip) output += text;
  };
  for (let i = 0; i < raw.length;) {
    const char = raw[i++];
    if (char === "{") {
      if (stack.length > 512) throw new Error("RTF nesting is too deep.");
      stack.push({ ...state });
    } else if (char === "}") {
      if (!stack.length) throw new Error("Invalid RTF groups.");
      state = stack.pop()!;
    } else if (char !== "\\") {
      if (char !== "\r" && char !== "\n") emit(char);
    } else {
      const control = raw.slice(i).match(/^([a-z]+)(-?\d+)? ?/i);
      if (!control) {
        const symbol = raw[i++];
        if (symbol === "*") state.skip = true;
        else if (symbol === "'") {
          const hex = raw.slice(i, i + 2);
          if (!/^[\da-f]{2}$/i.test(hex)) throw new Error("Invalid RTF character escape.");
          emit(new TextDecoder("windows-1252").decode(Uint8Array.of(parseInt(hex, 16))));
          i += 2;
        } else if (symbol === "~") emit(" ");
        else if (symbol === "_") emit("-");
        else if (symbol && /[{}\\]/.test(symbol)) emit(symbol);
        continue;
      }
      i += control[0].length;
      const word = control[1];
      const n = Number(control[2] ?? 0);
      if (["fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "header", "footer", "fldinst"].includes(word)) state.skip = true;
      else if (word === "bin") {
        if (n < 0 || i + n > raw.length) throw new Error("Invalid RTF binary length.");
        i += n;
      } else if (word === "uc") state.uc = Math.min(16, Math.max(0, n));
      else if (word === "u") { if (!state.skip) output += String.fromCharCode(n < 0 ? n + 65536 : n); fallback = state.uc; }
      else if (word === "par" || word === "line") emit("\n");
      else if (word === "tab" || word === "cell") emit("\t");
      else if (word === "row") emit("\n");
      else if (word === "emdash") emit("—");
      else if (word === "endash") emit("–");
      else if (word === "bullet") emit("•");
    }
  }
  if (stack.length) throw new Error("Unclosed RTF group.");
  return output.replace(/\n{3,}/g, "\n\n").trim();
}
