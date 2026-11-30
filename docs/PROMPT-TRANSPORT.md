# Writing prompt transport

A writing turn consists of the assembled system prompt and first-turn request. Request text never goes in an agent's command line or environment. Large fields open as lossless pages through the video's tools. This applies to new videos, revisions, remakes, carry-ons and polish turns because they share `Jobs.writeTurn`.

## Agent and operating system limits

The table describes the actual adapters, including Windows's fallback for a custom batch wrapper. Normal npm shims are resolved to their script or executable without `cmd.exe`. System and turn text use the channels in the second column on every OS.

| Agent | System text / turn text | macOS argv | Linux argv | Windows argv |
| --- | --- | --- | --- | --- |
| Claude Code | `--system-prompt-file` or `--append-system-prompt-file` / stdin | 1 MiB combined | 32 pages per string; combined varies | 32,767 UTF-16 units direct; 8,191 via cmd |
| Codex | JSON `systemPrompt` on stdin / JSON `prompt` on stdin | 1 MiB combined | 32 pages per string; combined varies | 32,767 UTF-16 units direct; 8,191 via cmd |
| OpenCode | prompt file referenced by config / stdin | 1 MiB combined | 32 pages per string; combined varies | 32,767 UTF-16 units direct; 8,191 via cmd |
| Antigravity | instructions in the stdin user event / same event | 1 MiB combined | 32 pages per string; combined varies | 32,767 UTF-16 units direct; 8,191 via cmd |
| Cursor | instructions on stdin / same stdin message | 1 MiB combined | 32 pages per string; combined varies | 32,767 UTF-16 units direct; 8,191 via cmd |
| GitHub Copilot | custom agent file / stdin | 1 MiB combined | 32 pages per string; combined varies | 32,767 UTF-16 units direct; 8,191 via cmd |

macOS's combined allowance includes environment strings and overhead. Linux counts terminating NULs, includes environment strings in the combined allowance, and limits an individual argument or environment string to 32 pages (131,072 bytes with 4 KiB pages). Its combined allowance depends on the stack limit: generally a quarter of RLIMIT_STACK, capped at 6 MiB, with a 32-page floor. Windows's direct allowance includes the terminating NUL; batch wrappers have the smaller cmd limit. The test uses the smallest command-line allowance, 8,191 characters, for every agent on every OS rather than selecting the most generous agent or system.

Sources: [Apple's ARG_MAX definition](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/syslimits.h), [Linux execve limits](https://man7.org/linux/man-pages/man2/execve.2.html), [CreateProcessW](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-createprocessw), [cmd limits](https://learn.microsoft.com/en-us/troubleshoot/windows-client/shell-experience/command-line-string-limitation).

Files and stdin streams have no command-line-sized total message limit imposed by these OS launch APIs. A pipe's buffer capacity is not a total-message cap: the writer and reader stream through it. Disk, memory, model context and CLI-specific input handling remain separate limits. No universal model-context size or additional CLI byte ceiling is asserted here; the transport tests use stand-in CLIs and do not establish that a model can attend to arbitrarily large inputs.

OpenCode's environment contains only its small configuration and the prompt file's path, never expanded prompt text. MCP tool descriptions and schemas are served through MCP, not argv. Other command-line metadata such as paths, headers and model names still consumes the OS allowance, independently of prompt growth.

## Assembly and overflow

Previously Codex put the entire system prompt in one JSON-escaped TOML developer setting, then escaped that setting again for Windows argv. A 28,000-byte base-prompt assertion could not bound project descriptions, their file index, the shelf, dynamic banned defaults, or later advice. Turn text already went on stdin. Codex now has one fixed developer instruction identifying the `systemPrompt` and `prompt` fields of a JSON first message on stdin. Its own base instructions remain in place; the growing guidance is carried in the first message rather than inserted directly as developer-role text.

The connector also has a 2,000,000-byte HTTP body limit. Each assembled field stays inline up to 128,000 JSON-encoded bytes, which leaves the bundled guidance (under 48,000 bytes in every style) room for a project's own skills before anything is paged. Above that:

1. The request moves to numbered `references/turn-request-N.md` pages.
2. Oversized system guidance moves to numbered `references/turn-system-N.md` pages.

Each replacement says what moved, its byte size, how many pages there are, and exactly how to open them with `read_skill` in `make-a-video`. No summary replaces the original words. Pages contain at most 16,000 UTF-16 units without splitting a surrogate pair; joining them reproduces the text exactly. They live in the job's `prompt-pages.json`, are accessible even without workspace file tools, and are replaced for each writing turn. Only the generated namespace can read them; this does not open arbitrary job files. Project skills' original files and full source passages remain available through the existing tools too.

The 48,000-byte bundled-knowledge target (what viewers notice, the make-a-video skill and the teaching skill given whole, with the style's toolkit; 45,321 bytes at most across every style and workspace mode, measured by `services/scenes/test/knowledge.test.ts`) remains a compactness check, not a promise about a growing request. The ingress limit on `POST /videos` is 8,000,000 bytes. Several text fields and the accumulated banned list have no individual bound, so there is no finite mathematical maximum for every assembled turn. The test deliberately combines validation's maxima even when their combined source text exceeds the ingress HTTP budget.

## Measured stress fixture

`services/scenes/test/assembled-prompt.test.ts` covers every style JSON, including styles not currently offered, plus automatic style selection, three workspace modes, six adapters and three OS transports. It uses eight skills of exactly 200,000 characters and 40 files each, 200 passages of 60,000 characters each, 400 accumulated banned entries with long alternatives, long metadata, a brief, revision, carry-on, polish and remake notes. It checks all adapters against an empty-prompt baseline, including OpenCode's environment, and measures the Windows custom-batch fallback after escaping.

| Measurement | Before | After |
| --- | --- | --- |
| Largest assembled system text | 2,809,806 UTF-8 bytes | Preserved in pages |
| Largest assembled turn text | 2,660,212 UTF-8 bytes | Preserved in pages |
| Largest old system setting, Windows-escaped, without the rest of argv | 3,342,455 characters | No growing system setting |
| Largest tested command line, including custom batch wrapper | Exceeds the OS limit | 2,124 characters |
| Largest paged launch body with tool schemas and callback | Exceeds connector's 2 MB limit before paging | 17,725 bytes |

The largest aggregate fixture was the whiteboard style. Both fields of every combination are above the 128,000-byte inline threshold, so the test asserts each really moves to pages. These are stress measurements, not claimed finite maxima for unbounded fields. Payload sizes are unchanged in storage; only the bootstrap and OS launch channels become bounded.

Validation: both programs' typechecks passed. The focused Codex, assembled-prompt, knowledge and prompt-pages tests passed (28 tests). Coverage includes a spawned CLI receiving multi-megabyte stdin, exact inline thresholds, overflow of each field independently, lossless reconstruction, Unicode page boundaries, stale-page replacement, restricted page lookup and reading pages through the actual `read_skill` callback. No full suites, real agents or video production were run.
