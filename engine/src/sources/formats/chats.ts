import { file, list, record, safeName, str, timestamp, type ExportFormat } from "./types";

function contentText(value: unknown): string {
  if (typeof value === "string") return value;
  return list(value).map(block => typeof block === "string" ? block : str(record(block).text)).filter(Boolean).join("\n");
}
function turn(sender: string, date: string, text: string, id?: string): string {
  return `## ${sender || "System"}${date ? " — " + date : ""}${id ? " {#message-" + id.replace(/[^\w-]/g, "") + "}" : ""}\n\n${text}`;
}
function conversations(json: unknown): unknown[] { return Array.isArray(json) ? json : [json]; }
export const chatgpt: ExportFormat = {
  id: "chatgpt", read({ json }) {
    const chats = conversations(json);
    if (!chats.some(c => "mapping" in record(c))) return undefined;
    return chats.map(record).filter(c => "mapping" in c).map(chat => {
      const mapping = record(chat.mapping);
      let leaves = str(chat.current_node) && mapping[str(chat.current_node)] ? [str(chat.current_node)] : Object.keys(mapping).filter(id => !list(record(mapping[id]).children).some(child => typeof child === "string" && mapping[child]));
      if (!leaves.length) leaves = Object.keys(mapping);
      const selected = new Set<string>();
      for (const leaf of leaves) {
        let id = leaf;
        const seen = new Set<string>();
        while (id && mapping[id] && !seen.has(id)) { seen.add(id); selected.add(id); id = str(record(mapping[id]).parent); }
      }
      const messages = [...selected].map(id => record(record(mapping[id]).message)).filter(m => Object.keys(m).length)
        .sort((a, b) => (Number(a.create_time) || 0) - (Number(b.create_time) || 0));
      const title = str(chat.title) || "Conversation";
      const turns = messages.map(m => {
        const content = record(m.content);
        const text = contentText(content.parts) || str(content.text);
        return text ? turn(str(record(m.author).role), timestamp(m.create_time), text) : "";
      }).filter(Boolean);
      return file(safeName(title) + ".md", `# ${title}\n\n${turns.join("\n\n")}`);
    });
  },
};
export const claude: ExportFormat = {
  id: "claude", read({ json }) {
    const chats = conversations(json);
    if (!chats.some(c => Array.isArray(record(c).chat_messages))) return undefined;
    return chats.map(record).filter(c => Array.isArray(c.chat_messages)).map(chat => {
      const title = str(chat.name) || str(chat.title) || "Conversation";
      const turns = list(chat.chat_messages).map(record).sort((a, b) => str(a.created_at).localeCompare(str(b.created_at))).map(m =>
        turn(str(m.sender), timestamp(m.created_at), str(m.text) || contentText(m.content)));
      return file(safeName(title) + ".md", `# ${title}\n\n${turns.join("\n\n")}`);
    });
  },
};
export const telegram: ExportFormat = {
  id: "telegram", read({ json }) {
    const root = record(json);
    const chats = Array.isArray(record(root.chats).list) ? list(record(root.chats).list) : [root];
    if (!chats.some(c => Array.isArray(record(c).messages))) return undefined;
    return chats.map(record).filter(c => Array.isArray(c.messages)).map(chat => {
      const title = str(chat.name) || "Chat";
      const turns = list(chat.messages).map(record).map(m => {
        const text = typeof m.text === "string" ? m.text : list(m.text).map(t => typeof t === "string" ? t : str(record(t).text)).join("");
        const media = [m.photo, m.file].filter(v => typeof v === "string").map(v => `File: ${str(v)}`).join("\n");
        return turn(str(m.from) || str(m.actor), str(m.date), [m.reply_to_message_id ? `Reply to message ${m.reply_to_message_id}` : "", text || str(m.action), media].filter(Boolean).join("\n\n"), String(m.id ?? ""));
      });
      return file(safeName(title) + ".md", `# ${title}\n\n${turns.join("\n\n")}`);
    });
  },
};
export const whatsapp: ExportFormat = {
  id: "whatsapp", read({ name, text }) {
    if (!/\.txt$/i.test(name)) return undefined;
    const messages: Array<{ date: string; body: string }> = [];
    const pattern = /^(?:\[([^\]]*\d{1,2}:\d{2}[^\]]*)\]\s*|(\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4},?\s+\d{1,2}:\d{2}[^\n]*?)\s+-\s+)(.*)$/;
    for (const line of text.replace(/^\uFEFF/, "").replace(/[\u200e\u200f]/g, "").replace(/\r\n?/g, "\n").split("\n")) {
      const match = pattern.exec(line);
      if (match) messages.push({ date: match[1] || match[2], body: match[3] });
      else if (messages.length) messages[messages.length - 1].body += "\n" + line;
    }
    if (!messages.length) return undefined;
    const title = name.split("/").pop()!.replace(/\.txt$/i, "");
    return [file(safeName(title) + ".md", `# ${title}\n\n` + messages.map(m => {
      const split = /^([^:\n]+): ([\s\S]*)$/.exec(m.body);
      return turn(split?.[1] ?? "System", m.date, split?.[2] ?? m.body);
    }).join("\n\n"))];
  },
};
