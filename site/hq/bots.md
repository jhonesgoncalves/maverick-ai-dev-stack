# Configure your bots

A bot is a name, a role, some instructions, an AI to think with and a limit on what it may touch. This page explains each choice, the file behind it and the limits of the office.

## Hiring

Press **Hire**. There are four ways in:

- **Describe it.** Write one sentence, such as *someone who reads my API and keeps the docs up to date*. An AI drafts the name, the role and the instructions, and you check them before the bot joins. In rehearsal, the closest ready-made role is used instead.
- **A whole team.** One click hires everyone, with their reviewers set.
- **One of 14 roles**, each with instructions that work as they are.
- **A blank bot.**

<LensShot src="hq-hire" caption="Describe a bot, hire a team, or choose one person." />

### Teams

| Team | Who | Good for |
|---|---|---|
| Product squad | Lead, architect, builder, tester, reviewer, writer | From an idea to a reviewed branch |
| Bug squad | Lead, bug hunter, tester, reviewer | Finding a cause and proving the fix |
| Quality desk | Reviewer, tester, security, performance | Hardening what you have |
| Launch crew | Lead, product manager, writer, marketer | Docs, release notes and the launch post |
| The duo | Builder, reviewer | The smallest useful team |

## The form

<LensShot src="hq-bot" caption="One form. The preview follows every change." />

### Instructions

Write to the bot, in the second person. Good instructions say what it does, how it works, what it reports and what it must not do. Four short paragraphs beat a page.

Facts that every bot needs, such as conventions and links, belong in the settings, under **What every bot should know**, not in each bot.

### What it may do

| Choice | It can | Use it for |
|---|---|---|
| **Reads only** | Read the project and answer. This is the default | Leads, reviewers, researchers |
| **Edits on its own branch** | Change files in a private copy, on a git branch. Needs a git repository with a commit | Anyone who builds |
| **Edits your project** | Change files right in your folder. One such bot works at a time | Small projects, or work that depends on uncommitted files |
| **Full access** | Also run any command with your user account | Only when you trust the tool and the job |

With the two editing choices, the bot can also run your project's own checks when its AI tool can limit commands to them. The [permission ceiling](/lens/agents#permission-levels) of the repository comes first: with the default ceiling (`edit`), jobs of a full-access bot are refused.

::: warning A branch is not a sandbox
A private copy keeps a bot's edits away from your files. It does not lock the bot in: what each AI tool can reach depends on that tool. Keep full access for the cases that need it.
:::

### Engine

Leave **Repository default** and the bot uses the provider, model and reasoning [configured for the repository](/lens/agents#workflow-defaults). Or choose them per bot: a strong model for the lead and the reviewer, a fast one for the researcher. A reviewer from another vendor catches more, because models are kinder to their own work.

You can change the engine at any time. The bot keeps its name, notes and jobs.

### Team and routines

- **Room** groups desks on a shared rug. Type a new name and the office makes room for it.
- **Changes reviewed by** sends each change made on a branch to another bot before the job counts as done.
- **Leads the team** makes this bot the one that gets goals first.
- **A change is done only when the project's checks pass** is on for every bot. Turn it off for a bot that writes drafts or documents.
- **Skills** are the ones your project already has in `.agents/skills`, `.claude/skills` or `.codex/skills`. The bot reads the ones you pick, up to six, before each job. They are text: they give no access.
- **Runs a day, at most** gives one bot a limit of its own.
- **Routines** give the bot a job every hour, day, weekday or week, on the day you choose, or at each **new commit** on the branch you have checked out. They run while the HQ runs, with or without its page open, count toward the daily limit and are skipped while the previous one is still open. A time that passed while the HQ was closed is not caught up. A routine that arrives with a pull, or whose bot changed there, runs on your machine only after you press **Allow on this machine** on the bot's panel.

### Notes

After a job, a bot can write down a lasting fact, such as *the tests need Docker running*. It reads its notes before every job. You can read, add and remove them on the bot's panel. Each bot keeps its 40 most recent notes, on your machine only.

## Limits

| Setting | Default | What happens at the limit |
|---|---|---|
| Bots at the same time | 3 (up to 12) | Other jobs wait in the queue |
| Runs a day | 60 | Queued jobs wait until tomorrow. Each turn of a meeting and each drafted bot is a run |
| Budget a day | none | Same. It counts only the cost that providers report or that [your prices](/lens/configuration#agent-runtime) estimate, and a run already going can pass it |
| Minutes per run | 20 | The run is stopped and the job fails |
| Review rounds | 2 | The job comes to you |
| Fixes after a failed check | 2 | The job comes to you. 0 turns checks off |
| Ask before delegated writes | on | A bot cannot give another bot work in your project folder, or with full access, unless you approve |

### Private checkouts

A bot that works on a branch starts from a clean checkout. Two settings make it usable:

- **Lend them the dependencies** lends your installed `node_modules`, so tests run without installing anything. Yours stays safe: the checkout gets a folder of its own, so a bot that reinstalls or deletes packages there does not touch it, and a bot with full access gets a copy where the disk can make one cheaply. It is skipped when [`loop.setup`](/reference/config) installs them.
- **Ignored files they need** copies files git ignores, such as `.env.test`. They are never committed. The list is empty on purpose: bots can read what you put there, so never list a file with real keys.

Some limits cannot be changed: hand-overs go at most three levels deep, a mission has at most 16 jobs, a bot never gets work from a chain it is already part of, and an office has at most 40 bots.

## Files

```text
.maverick/office/
├── office.json          name, room, limits, desks you moved
├── KNOWLEDGE.md         what every bot should know
├── missions/            your missions, one file each
├── bots/
│   ├── maestro.md       one file per bot
│   └── bolt.md
└── state/               jobs, attached files, events, notes, transcripts and the alert address (git-ignored)
```

Commit everything except `state/`, which the office already ignores: your team gets the same bots, and changes to them are reviewed like code. You can edit the files by hand; the office reads them again when the page loads.

A bot file is front matter plus instructions:

```markdown
---
id: bolt
name: Bolt
role: Builder
room: Build
lead: false
look:
  kind: person
  skin: "#DFA06E"
  hair: short
  hairColor: "#5A3825"
  shirt: "#F2B632"
  extra: cap
provider: claude-code
model: sonnet
effort: high
permission: edit
workspace: branch
reviewer: hawk
routines: []
enabled: true
---

You implement changes. Read the code around the change first and match its style.
```

| Field | Values |
|---|---|
| `permission` | `read-only` (default), `edit`, `full` |
| `workspace` | `branch` (default), `project` |
| `provider`, `model`, `effort` | Optional. Without them, the repository default |
| `look` | `kind`: person, robot. `hair`: short, side, bob, long, bun, ponytail, curly, afro, mohawk, bald. `extra`: none, glasses, headphones, beard, cap, beanie, crown, bow, flower, scarf. `skin`, `hairColor` and `shirt` take the colors the form offers |
| `checks`, `skills`, `dailyRuns` | `true` (default) or `false`; names of project skills; a number |
| `routines[]` | `id`, `title`, `prompt`, `every` (hour, day, weekday, week, commit), `at` (`09:00`), `weekday` (0 is Sunday), `enabled` |

## Sharing a team

Press ⌘K and choose **Share the team** to save your bots and missions in one file. Jobs, notes, attached files and the alert address are left out.

A team you bring in arrives **off duty and reading only**, with its routines off. Read the instructions of each bot before you give it access: they are somebody else's words.

## From the terminal

```bash
maverick hq                              # open it, until Ctrl+C
maverick hq start                        # run it in the background
maverick hq stop
maverick hq roles                        # roles and teams you can hire
maverick hq team bug-squad               # hire a team
maverick hq hire reviewer --name Ada --provider codex
maverick hq list
maverick hq remove ada
```

All of them accept `--json`, and `--port` chooses the port when the HQ opens. One process runs a project's office at a time, so while the HQ runs, change the team on its page.

## HTTP API

The page of the HQ is a client of a small JSON API on the same address. It follows the [conventions of the Lens API](/lens/api#conventions): loopback only, and every write needs the token of the page. It can change between minor versions.

| Request | Body or query | Result |
|---|---|---|
| `GET /api/office` | | Everything the page shows: settings, mode, bots, jobs, presence, feed, today's totals and the catalog of roles and teams |
| `GET /api/office/job` | `id` | One job with its conversation, live events, jobs handed over and change |
| `GET /api/office/notes` | `id` | A bot's notes |
| `GET /api/office/replay` | `day` (`2026-10-13`) | The events of a day |
| `POST /api/office/bot` | bot fields; `id` to change one | The saved bot |
| `POST /api/office/bot/remove` | `id` | Cancels its open jobs and deletes its file and notes |
| `POST /api/office/team` | `team` | Hires a ready-made team |
| `POST /api/office/draft` | `text` | A bot drafted from a description. Nothing is saved |
| `GET /api/office/run` | `id`, `index` | The events of a finished run |
| `GET /api/office/search` | `q` | Jobs, notes and bots that match |
| `GET /api/office/numbers` | `days` (1 to 90) | Totals by day and by bot |
| `GET /api/office/issues`, `export` | | Open issues of the repository; the team as a file |
| `GET /api/office/file` | `id`, `name` | A file attached to a job |
| `POST /api/office/job` | `text`, `agent` (default: the lead), `files[]` (`name`, `data` in base64), `later` | Queues a job, or keeps it in the backlog |
| `POST /api/office/job/start`, `edit`, `drop` | `id`, plus `text`, `agent`, `title` | Starts, changes or deletes a job of the backlog |
| `POST /api/office/mission`, `mission/save`, `mission/remove` | `id`, `values`, `agent`; `title`, `text`, `to` | Starts, saves or deletes a mission |
| `POST /api/office/issues` | `numbers[]`, `agent` | Brings issues to the backlog |
| `POST /api/office/import` | `team` | Adds a team from a file |
| `POST /api/office/alerts`, `alerts/test` | `desktop`, `pushUrl` | Where alerts go |
| `POST /api/office/meeting` | `text`, `bots[]`, `rounds` | Queues a meeting |
| `POST /api/office/job/reply`, `decide`, `retry`, `cancel`, `seen`, `accept` | `id`, plus `text`, `approve` or `index` | Answers, approves, restarts, stops or dismisses a job, or starts one a meeting suggested |
| `POST /api/office/job/apply`, `undo`, `rewind`, `discard` | `id` | Puts a branch's change in the working copy, takes it out again, drops the last round, or deletes the branch |
| `POST /api/office/job/pr` | `id`, `title`, `text`, `draft` | Pushes the branch and opens a pull request |
| `POST /api/office/pause`, `stop` | `paused` | Pauses or opens the office; stops every run |
| `POST /api/office/settings` | settings fields, `knowledge` | The saved settings |
| `GET /api/office/flows` | | Flows, their next starts, the last runs, routines, connections (without keys) and the library |
| `GET /api/office/flow`, `flow/log` | `id` of the flow; `id` of the run | A flow with what is missing, its last values and runs; a run with what each step gave |
| `POST /api/office/flow` | `flow`, `create` | The saved flow and what is missing |
| `POST /api/office/flow/review`, `flow/tidy`, `flow/times`, `flow/draft` | `flow`; `schedule`; `text` | What is missing, a clean layout, the next starts, a drafted flow. Nothing is saved |
| `POST /api/office/flow/turn`, `flow/remove`, `flow/library`, `flow/import` | `id`, `on`; `flow` | Lets a flow start by itself, deletes it, adds one from the library or a file |
| `POST /api/office/flow/run`, `flow/test`, `flow/replay` | `id`, `inputs`, `pins`; `id`, `node`; `run`, `node` | Runs a flow, one step, or an old run from a step on |
| `POST /api/office/flow/answer`, `flow/cancel`, `flow/pin` | `run`, `step`, `button`, `text`; `run`; `id`, `node`, `on` | Answers a question, stops a run, keeps a result |
| `POST /api/office/connection`, `connection/test`, `connection/remove`, `connection/chats` | `service`, `name`, `values`; `id` | Saves, tests or deletes a connection; who wrote to a Telegram bot |
| `POST /api/hooks/<flow>` | any JSON, with the flow's own key | [Starts a flow](./flows.md#starting-a-flow-from-a-program) |
| `POST /api/office/note`, `note/remove` | `id`, `text` or `note` | The bot's notes |

`GET /api/events` streams an `office` event for each change, with a `kind`: `presence`, `job`, `line`, `feed`, `paused`, `notice`, `team`, `flows` or `run`. `GET /api/agents`, `GET /api/agents/models` and `POST /api/agents/trust` work [as in Lens](/lens/api#agents).

## Troubleshooting

| You see | Why | What to do |
|---|---|---|
| *provider … is not trusted in this repository* | The bot's AI is not on the trust list | Allow it under **Engines** |
| *permission … exceeds runtime.maxPermission* | The bot asks for more than the repository allows | Lower its access, or raise the ceiling after a review |
| *needs a git repository with at least one commit* | Branches need git history | Commit once, or choose **Edits your project** |
| *The change does not apply cleanly* | Your files changed since the branch started | Merge the branch yourself, or ask the bot to redo it |
| *Maverick HQ is already running for this project* | The terminal tried to change the team while the HQ holds the office | Use its page, or run `maverick hq stop` first |
| *Maverick HQ did not start* | The background process ended early | Read `.maverick/office/state/hq.log`, or run `maverick hq` to see the error |
| The checks fail only on the branch | The private copy lacks something your folder has | Turn on **Lend them the dependencies**, list the ignored files it needs, or install in [`loop.setup`](/reference/config) |
| A job says *Goes on at …* | Its AI reached the limit of your plan | Wait, or give the bot another engine |
| *Install the GitHub CLI* | Issues and pull requests go through `gh` | Install it and run `gh auth login` |
