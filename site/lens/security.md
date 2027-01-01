# Security model

Lens runs a web server on your machine that can read your repository and start commands in it. This page explains what protects it, what it trusts and where its responsibility ends.

## Summary

| Threat | Protection |
|---|---|
| Someone on your network opens Lens | Binds to loopback only; any other host is refused at startup |
| A malicious website reads your project through Lens (DNS rebinding) | Requests whose `Host` is not loopback get `421` |
| A malicious website makes Lens change files (CSRF) | Every `POST` needs a per-process token only the Lens page knows, and a loopback `Origin` |
| A document injects script into the page | Markdown is escaped before formatting; a Content Security Policy limits scripts to the page itself |
| Lens is framed by another site (clickjacking) | `frame-ancestors 'none'` |
| A request reads arbitrary files | Only task files by validated name, and only source files the analysis already knows |
| A request runs arbitrary commands | Only a fixed list of Maverick commands with validated arguments |
| An agent does more than you allowed | Trusted providers only, capped by `runtime.maxPermission`, checked before start |
| A bot is talked into more than its job by a file or a colleague | Its own access is the limit, and a hand-over that could edit your project folder or has full access waits for your approval |
| Project data leaves the machine | No telemetry, no outbound requests from the server or the page |

## Network exposure

`maverick lens` accepts only `127.0.0.1`, `localhost` and `::1` as `--host`, and refuses to start otherwise. There is no option to listen on `0.0.0.0` or a LAN address, and there is no authentication layer, because nothing outside your machine should ever reach it.

If you need to look at Lens from another device, don't: run Lens on that device against its own checkout instead. Tunnelling the port exposes a process that can start agents with your account.

## Requests from other websites

A page you visit in the same browser can send requests to `127.0.0.1:4173`. Lens defends against that in three layers:

1. **Host check.** Every request — read or write — must carry a loopback `Host` header. A DNS-rebinding page, which reaches Lens through a hostname it controls, is refused with `421 Misdirected Request` and cannot read the index or your source.
2. **Write token.** At startup Lens generates 24 random bytes and embeds them in the HTML it serves. Every `POST` must send them as `x-lens-token`. Another origin cannot read the page, so it cannot learn the token.
3. **Origin check.** A `POST` carrying a non-loopback `Origin` is refused even with a token.

The token changes every time Lens restarts; an old tab must be reloaded.

## The page

- Responses set `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'`. The only third-party requests the page may make are for fonts.
- Every Markdown renderer escapes text first and then adds formatting, so HTML or script inside a PRD, a doc or a transcript is displayed as text.
- Links in documents open only `http` and `https` URLs, in a new tab, without a referrer.
- The page stores only your reviewer name and preferred editor in `localStorage`.

## Maverick HQ {#the-hq}

[Maverick HQ](../hq/index.md) is a separate local server with the same protections as Lens: loopback only, a token on every write and the same page policy. Its bots run through the same code as any other agent run: the trust list, the permission ceiling, hooks and transcripts all apply. On top of that:

- A new bot **reads only** until you choose otherwise.
- A bot never starts another one. It asks the office, which checks the limits on depth, jobs per mission, runs a day and bots at a time.
- A bot that edits on a branch works in a git worktree under `~/.maverick/office/`. The worktree is removed when the run ends and the branch stays. Maverick never pushes it, and only you apply it.
- Reviews and meetings always run read-only, whatever the bot's access is.
- Checking a change runs your project's own commands on code a bot wrote, with your user account, as `maverick verify` does.
- Nothing is pushed unless you press **Pull request** and confirm.
- Attached files are served only as images or downloads, never as pages. SVG and HTML are refused.
- Alerts go out only to an address you typed, over `https`, with the bot's name and the job's title. Besides alerts, HQ sends requests only for the steps of a flow you run or turn on, for the test of a connection, and to Telegram when a flow waits for your messages.
- Flow requests go through one function. It checks every address a name resolves to, connects to the one it checked, refuses private networks unless the connection allows them, follows redirects only for reads and without your key, and limits size and time.
- Connection keys, what is switched on and the runs live outside the project, in `~/.maverick/hq/`, readable only by your user and not encrypted. Keys never go to the page or a flow file, and are removed from results if a service or a bot repeats them. A bot with full access could still read your files.
- A flow starts by itself only after you turn it on, on that machine. If a pull changes it, a flow it runs or the access of its bots, it turns off. Its texts are filled by looking values up: nothing in a flow is evaluated as code.
- `/api/hooks/<flow>` takes a key of its own for each flow, refuses any request from a web page, and answers the same for a wrong name and a wrong key. Bots that edit wait for your approval in flows started from outside.
- Issues from GitHub wait in the backlog and reach a bot marked as somebody else's words. A team from a file arrives off duty and reading only.
- Jobs, notes, events and transcripts stay in `.maverick/office/state/`, which is git-ignored.

Two things to keep in mind. A branch separates files, not permissions: a bot with full access can reach anything your user account can. And what a bot reads can influence it, including the notes it writes for itself, so look at a bot's notes now and then and keep unattended routines read-only.

## Reading files {#reading-files}

Lens never reads a path you give it directly:

- **Task files** (`/api/artifact`) must be named `NAME.md` or `subtasks/NAME.md` inside the task folder; `..` is rejected.
- **Transcripts** (`/api/agents/transcript`) must be a `*.jsonl` name inside the task's `runs/` folder.
- **Source** (`/api/source`) is served only for files the analysis indexed — source files, route files and package manifests. `.env` files, secrets and anything outside the indexed set return `404`.
- **Environment variables** are detected by name in the code; their values are never read.

## Running commands

Lens runs Maverick in-process, through the same entry point as the CLI, and only these commands:

| Area | Commands |
|---|---|
| Task | `validate`, `verify`, `guard`, `security`, `deps`, `readiness`, `review --diff`, `checkpoint`, `pr`, `subtask set`, `flow run`, `new` |
| Agents | `agent trust`, `agent untrust`, `agent stage`, `agent run` |
| Capabilities | `catalog`, `add`, `remove`, `installed`, `sync` — previewed with `--dry-run` before `--yes` |
| Settings | `config show`, `doctor`, `language`, `stack`, `adapter install` |

Arguments are validated before they reach the command: task ids, subtask ids, statuses, provider ids, model ids (no spaces or shell characters), effort and permission levels, language codes and capability references. Commands run one at a time.

Some of these commands start processes, exactly as they would from your terminal: `verify` runs your project's lint, typecheck, test and build commands, and capability installs with `--allow-exec` register an MCP server command. Lens asks for explicit confirmation before installing anything that starts a process.

## Agents

Agents are the most powerful thing Lens can start, so they have their own rules — see [Agents](./agents.md#the-trust-model):

- A provider runs only after it is listed in `runtime.trusted` in `.maverick/config.json`, through **Trust** or `maverick agent trust`. The change is a file in the repository, visible in review.
- `runtime.maxPermission` (default `edit`) caps every run; a run can lower its permission, never raise it.
- Levels a provider cannot enforce exactly are not offered for it.
- The run is resolved and checked before anything changes, and every run writes a transcript.
- Agents run with your user account. Lens cannot sandbox them beyond what the provider's own permission flags do.

## Privacy

Lens has no telemetry and no update check. The server makes no network requests; agents you start talk to their own providers, as they would from your terminal. Git author names shown in Team stay on your machine. The index cache in `.maverick/cache/` contains document text and paths, so keep it out of version control.

## Reporting a vulnerability

See the project's [security policy](/security).
