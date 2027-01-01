# Maverick HQ

<p class="mv-kicker">YOUR AI TEAM, IN ONE ROOM</p>

Maverick HQ is an office where your AI bots work side by side. You hire a team, write a goal, and watch who is reading, who is editing, who is waiting for a colleague and who is standing at your desk with a question.

```bash
maverick hq
```

<LensShot src="hq" caption="A team at work. Maestro split the goal into jobs and waits for the others." />

It is an app of its own, on your machine: no Lens, no account and no cloud. It uses the AI tools you already have (Claude Code, Codex, Gemini CLI and [the others](/lens/agents#providers)) with your own sign-in, and no bot goes past the trust list and the permission ceiling of your repository.

## Your first team in two minutes

1. Run `maverick hq` in your project. The room is empty.
2. Choose a team, such as **Product squad**. Six bots walk in, each with a role, instructions and an access level.
3. Write a goal in the bar under the room and press Enter.
4. Watch. Click any bot to see what it is doing, or open the **Work** tab to follow the whole mission.
5. When a bot changed files, read the change and press **Apply to my project**.

::: tip Nothing to set up first
Until you trust an AI for this repository, the office is in **rehearsal**: bots are simulated, no model runs, nothing is spent and no file changes. The queue, the hand-overs, the reviews and the questions are the real ones. Use it to learn the office, or to show it. The chip at the top left always says which mode you are in.
:::

To go live, press **Engines**, allow an AI you have installed, then press the **Rehearsal** chip.

<LensShot src="hq-engines" caption="Engines: which AI tools bots may use in this project, and the most any of them may do." />

## Keep it running

`maverick hq` lives in your terminal and closes with Ctrl+C. To let bots and [routines](./bots.md#team-and-routines) go on with the terminal and the browser closed, run it in the background:

```bash
maverick hq start
```

| Command | What it does |
|---|---|
| `maverick hq` | Opens the HQ. If it already runs in the background, opens its page |
| `maverick hq start` | Starts it in the background and opens the page |
| `maverick hq status` | Says whether it runs, and where |
| `maverick hq stop` | Stops it. Jobs that were running go back to the queue |

Each project has its own HQ, and several can be open at once: each one takes the next free port from 4180. It does not start with your computer. After a restart, run `maverick hq start` again.

## Reading the room

Everything you see comes from something that happened. Only the strolls of free bots are for show.

| In the room | What it means |
|---|---|
| A speech bubble | What the bot is doing right now. Its sign, and the light of the laptop, say the kind of work: thinking, reading, writing, running a command or on the web |
| Someone walking over with a sheet | Work handed to a teammate |
| A bot at your desk with its hand up | It has a question, or a job needs your approval |
| A paper plane | Yellow is a job from you, orange work handed over, green a result coming back, purple a change sent for review |
| Bots around the round table | A meeting. The one talking has the speech bubble |
| Papers on a bot's desk | Jobs it finished |
| Papers on your desk, with a number | Things that need you |
| A red bubble | A job failed. Click to see why |
| Confetti | A job was finished |

Scroll or pinch to zoom, drag to move around and double-click to see the whole room again. Every bot is also listed, with its state in words, in the **Team** tab: you can use the office without the picture.

## Giving work

Write in the bar under the room. The picker on its left says who gets the job: the team lead by default, or the bot you clicked last.

- **Give a goal to the lead** when it takes several people. The lead reads the project, splits the goal and hands each part to the right bot. Parts that depend on each other run in order; the rest run in parallel.
- **Ask one bot** when you know who should do it. It is faster and cheaper.

<LensShot src="hq-work" caption="The Work tab shows each mission with the jobs it was split into." />

Attach images, PDFs or text files with the paper clip, or paste a screenshot straight into the bar. The list button keeps what you wrote for later instead of starting it.

### Missions

Requests you make often are **missions**: a text with blanks. *Build a feature*, *Fix a bug*, *Write release notes* and six more come with every office. Fill in the blanks and press **Start**.

<LensShot src="hq-mission" caption="A mission asks only for what changes each time." />

Write your own with **New mission**, or press **Save as a mission** on a job that went well. Put <code v-pre>{{version}}</code> where something changes, or <code v-pre>{{version|the next one}}</code> to suggest an answer.

Open a job to read the conversation, follow the bot step by step while it works, and go on talking: a reply continues the same job, with everything said before.

### What happens to a job

![You give a goal, the office queues it and runs a bot, and the bot can hand work over, get reviewed, ask you or finish](/method/hq-loop.svg)

Bots never start each other. Each run ends with a request, and the office decides whether to carry it out. That is why one place can hold every limit, and why a job that waits for others costs nothing while it waits.

## The board

Press **Board** to see the same work as columns: backlog, up next, working, needs you and done.

<LensShot src="hq-board" caption="The board. Drag a card out of the backlog, or press Start, and its bot begins." />

The **backlog** is for ideas. Nothing in it runs or costs anything until you start it. The GitHub button brings open issues from your repository, through the `gh` command and your own sign-in.

::: warning Issues are written by other people
A bot reads the whole text of an issue. HQ marks it as somebody else's words, which helps but is no guarantee. Read an issue before you hand it to a bot that can edit.
:::

## Flows and routines

Press **Flows** to draw work that always goes the same way: a bot looks, a condition decides, another bot fixes, you approve. Run it by hand, or let an hour, a commit or a message start it.

<LensShot src="hq-flow" caption="A flow, with the bots that do each step." />

See [Flows and routines](./flows.md), and [Connections](./connections.md) to send results to Slack, GitHub, your phone and others.

## When a bot needs you

It walks to your desk, and the **Needs you** tab lists it. There are three kinds:

- **A question.** Answer it and the job goes on from where it stopped.
- **An approval.** A bot wants to give another bot a job that edits your project folder or has full access. Read it, then approve or decline.
- **Something failed.** See the reason, try again or dismiss it.

<LensShot src="hq-needs-you" caption="Quill has a question. The job waits at no cost until you answer." />

### Alerts when you are not looking

When a bot needs you, finishes or gets stuck and nobody has the page in view, HQ notifies you on your computer (macOS and Linux). Press the bell to also send alerts to an address: [ntfy](https://ntfy.sh) puts them on your phone, and Slack, Discord and Teams work with their webhook addresses.

An alert holds the bot's name and the title of the job, nothing else. The address stays on your machine.

## Taking the changes

A bot that **edits on its own branch** works in a private copy made from your last commit. Your files do not change while it works, and several bots can build at once without stepping on each other.

### Done means the checks pass

When a bot says it is done, HQ runs your project's own checks (the ones `maverick verify` finds) in the bot's private copy. If one fails, the bot gets the output and fixes its work, up to twice. After that, the job comes to you.

A check that already failed before the change is marked as such and is not held against the bot.

### Read it and comment

Press **Read and comment** to see the change. Click any line to write a comment, collect as many as you like and send them together. The bot answers each one in the next round.

<LensShot src="hq-change" caption="Comments wait beside their lines until you send them all at once." />

Then you choose:

| Button | What it does |
|---|---|
| **Apply to my project** | Puts the change in your folder as uncommitted edits, so you can read, test and commit it yourself. If any part conflicts, nothing is applied |
| **Undo in my project** | Takes an applied change out again. If you edited those lines since, nothing is undone |
| **Pull request** | Pushes the branch and opens a pull request with `gh`, `glab` or `az`. It asks first, and starts as a draft |
| **Drop the last round** | Puts the branch back to how it was before the last run. Not available once the branch is pushed |
| **Copy merge command** | Copies `git merge maverick/office/…`, if you prefer to merge the branch |
| **Discard** | Deletes the branch and its work |

Give a bot a **reviewer** and no change reaches you unread: the reviewer opens the branch, and either approves it or sends it back with what to fix. After two rounds without agreement, you decide.

::: warning Uncommitted work is not in the copy
A branch starts at your last commit. If the bot needs something you have not committed yet, commit it first, or let the bot edit your project directly.
:::

## Meetings

Press **Meeting** and pick two to six bots. Each one speaks in turn, having read what the others said, and the first bot you picked writes the minutes. Meetings only read: they never change a file.

<LensShot src="hq-meeting" caption="Four bots discuss a release. The conversation is on the right, as it happens." />

The minutes can suggest next jobs. They are suggestions: nothing starts until you press **Start** on one.

## Finding things again

Press **⌘K** (Ctrl+K) to search jobs, conversations, notes and bots, or to run any command. Open a job and choose **Step by step** to see what a finished run did, tool by tool, with the time each step took.

The **Today** tab starts with what happened since your last visit.

## Numbers

Press **Numbers** to see runs, results and cost by day and by bot.

<LensShot src="hq-numbers" caption="Who did what, how often work came back, and what the AIs reported it cost." />

**Sent back** counts the times a check or a reviewer returned a bot's work. A bot that is sent back often needs better instructions, or a stronger model.

## Making it yours

Press the gear to name the office (the name goes on the wall), choose the room and set the limits. Press the grid button to drag desks around.

<LensShot src="hq-blueprint" caption="Blueprint, one of five looks for the room. The interface around it stays the same." />

<LensShot src="hq-night" caption="Night shift." />

### Photos and videos

The camera button makes a picture or an eight-second video of your office for a post, a portrait, a story or a wide screen.

<LensShot src="hq-photo" caption="The photo booth. A story lines up the whole team under its office." />

Bot names and what they are doing appear in the picture, so look at it before you share it.

### Replay a day

The **Today** tab keeps what happened. Choose a day and press **Play** to watch it again in the room, up to twelve times faster. Quiet stretches are shortened. The last 30 days are kept on your machine.

## Staying in control

| You want to | Do this |
|---|---|
| Stop everything now | **Stop all**. Running jobs go back to the queue and the office pauses |
| Let the current work finish and start nothing new | **Pause** |
| Stop one job | Open it and press **Cancel this job**. The jobs it handed over stop too |
| Keep a bot but give it a rest | Open the bot and press **Send off duty** |
| Share your team, or bring one | Press ⌘K and choose **Share the team** |
| Limit what it can spend | Set **Runs a day** and **Budget a day** in the settings |

When an AI reaches the limit of your plan, its jobs are not failed: they wait, the page says until when, and bots with another AI go on.

If the HQ closes while bots work, their jobs go back to the queue and the office opens **paused** next time: nothing starts spending on its own.

## Next

- [Configure your bots](./bots.md): instructions, engines, access, routines, files and limits.
- [Agents](/lens/agents): how trust and the permission ceiling work everywhere in Maverick.
- [Security model](/lens/security#the-hq): what a bot can and cannot reach.
