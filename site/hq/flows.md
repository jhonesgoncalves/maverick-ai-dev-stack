# Flows and routines

<p class="mv-kicker">DRAW THE WORK ONCE, LET IT RUN</p>

A flow is a drawing of how work goes: who does what, what happens next, and when to ask you. You build it on a canvas with steps and lines, press **Run**, and watch each step light up. Give its start an hour or an event and it becomes a routine.

<LensShot src="hq-flow" caption="From bug to fix: one bot works, another checks, and nothing enters your project before you answer." />

## Your first flow in a minute

1. Open the HQ and press **Flows**.
2. Pick one from the library, such as **From bug to fix**. It opens with your own bots already in place.
3. Press **Run** and say what is broken.
4. Follow the lines. When the flow asks **Take it?**, answer in the box at the bottom. You can close everything and answer tomorrow.

In [rehearsal](./index.md#your-first-team-in-two-minutes) the whole flow runs with simulated bots, and no step that reaches outside really does.

### Other ways to begin

- **Draw it for me.** Describe what you want in a sentence, in any language. Your default AI draws the flow, HQ checks it, and it opens unsaved for you to read. In rehearsal you get the closest one from the library.
- **Blank flow.** Start from nothing.
- **Bring a file.** Open a flow someone shared. HQ lists what it can do before you run it.

## Building

| You want to | Do this |
|---|---|
| Add a step | Press the **+** on the edge of a step, press **N**, or double-click the canvas |
| Join two steps | Drag from the **+** of one to the other |
| Add a step at a chosen place | Drag from the **+** and let go on empty canvas |
| Put a step between two others | Point at the line and press the **+** in its middle |
| Move several steps | Hold Shift and drag around them, then drag one |
| Clean up | Press **T**. HQ places the steps in order |
| Undo | **⌘Z** or **Ctrl+Z**, up to 100 changes back |
| Save and run | **⌘S**, then **⌘Enter** |

A red mark on a step says what is missing, and the list at the top of the panel takes you to each one. An unfinished flow can be saved; it only cannot run. Changes you did not save are kept in your browser and come back when you open the flow again.

Prefer no mouse? The **List** button shows the same flow in order, and the **What comes next** part of every step adds and joins steps from the keyboard. Small screens open the list by default.

### Using what earlier steps gave

Every text can use results from the steps before it. Press **Use a result**, or type <code v-pre>{{</code>, and pick from a list that shows what each one held last time.

<LensShot src="hq-flow-results" caption="Results come with the value they had in the last run, so you pick by looking." />

It is written as <code v-pre>{{review.summary}}</code>. Add <code v-pre>{{review.summary|nothing found}}</code> to say what to use when it is empty. It only looks values up: there are no formulas and no code, and text that comes in this way is never read for more spots.

To decide on what a bot found, ask it for **answers**: a name, a kind (text, number, yes or no, list, one of several) and what it means. HQ checks them, and asks the bot once more when one is missing or has the wrong kind.

## The steps

| Step | What it does | Ways out |
|---|---|---|
| **Start** | When the flow begins. A flow can have several | |
| **Ask a bot** | One bot does one thing. It can go on from the branch of an earlier step | |
| **For each item** | The same work for every item of a list, up to 5 at the same time, even with one bot | |
| **Repeat until it passes** | One bot works, another checks. Notes go back until it passes, up to 5 rounds | Passed, Gave up |
| **Call a meeting** | 2 to 6 bots talk it through and leave minutes | |
| **Check a condition** | Compares results. No AI involved | Yes, No |
| **Choose a path** | One way out for each value | Yours, Otherwise |
| **Ask me** | Waits for you, with the buttons you name. It can take a comment and give up after some hours | One for each button |
| **Wait for all** | Brings parallel paths together, or goes on with the first | |
| **Wait** | Some minutes, or until an hour of the day | |
| **Prepare data** | Puts values together for later | |
| **Run another flow** | Uses a flow as one step, up to 3 deep | |
| **Add to the backlog** | Leaves a job for later. It does not start | |
| **Tell me** | On your desktop and phone, or to a [connection](./connections.md) | |
| **Use a connection** | Creates an issue, a page, a record… | |
| **Call an address** | Any web API | |
| **Run a project command** | Your tests, lint or a script of `package.json`. Only commands the project already has | Passed, Failed |
| **Use a change** | Applies what a bot changed, or opens a pull request | |
| **Note** | A sticky note for people | |

Any step can also get a way out for failures, be tried again up to 3 times, or be skipped for now. Open **When something goes wrong, and more** at the bottom of its panel.

Two lines from the same way out run at the same time. Where lines meet, the step waits for every path that is still coming and ignores the ones that were not taken.

## Trying things out

- **Try this step** runs one step alone, with what the steps before it gave last time. It is the real step: if it sends a message, the message is sent.
- **Keep its result** makes the next runs from the builder use the last result of that step instead of running it. It saves time and money while you work on what comes after. Runs that start by themselves ignore it.
- **Runs** lists everything that ran. Open one to walk through what each step gave, on the drawing as it was that day. **Run again from here** keeps the results up to that step and repeats the rest.

<LensShot src="hq-flow-run" caption="A finished run. Click a step to read what it gave, or go on from there." />

## Routines

A routine is a flow that starts by itself. **Routines** shows them all, with the next 24 hours on a line.

<LensShot src="hq-routines" caption="What happens today, and the switch for each one." />

**New routine** makes one from three answers: who, what and when. To turn a flow you already have into one, choose **A flow runs** there, or change how its start begins:

| It starts | What the steps can use |
|---|---|
| By hand | What you fill in |
| On a schedule: set hours, every hour or every few minutes, on chosen days and between chosen hours | `trigger.time` |
| On every new commit of your branch | `trigger.commits`, `trigger.range` |
| When files change, such as `src/**` | `trigger.files`, `trigger.count` |
| When a job of a bot finishes or fails | `trigger.title`, `trigger.text`, `trigger.summary`, `trigger.status` |
| When you write to your [Telegram bot](./connections.md#telegram) | `trigger.text`, `trigger.from` |
| When a program on your machine calls it | `trigger.data`, `trigger.text` |

Some things to know:

- **It is off until you turn it on, on each machine.** A flow that arrives with a pull stays off. When a pull changes it, a flow it runs, or what one of its bots may touch, it turns off until you look at it again.
- **The HQ has to be open.** `maverick hq start` keeps it running in the background. A time that passed while it was closed is skipped, unless you choose **Run late when the HQ was closed**; then it runs once.
- **One at a time.** When it starts again while still running, the new start is skipped, or waits its turn if you say so.
- **Five failures in a row** turn it off, and you are told.

The routines you set inside a bot's own form still work and show up in the same list.

### Starting a flow from a program

Choose **A program** as the start, save, and turn the flow on. The panel gives you a command to copy:

```bash
curl -X POST http://127.0.0.1:4180/api/hooks/my-flow \
  -H "Authorization: Bearer $HOOK_TOKEN" \
  -d '{"what": "ever you send"}'
```

Each flow has its own key, kept on your machine. Only programs on the same machine can call it, and web pages are refused. Add an `Idempotency-Key` header to make a repeated call count once. At most 30 calls a minute are taken. The answer is `409` when the flow is still running and does not queue, and `503` while the office is paused.

::: warning What comes from outside is only information
When a flow starts from a message or a program, a bot that can edit waits for your approval before it begins, even when it may normally work alone, and nothing it learns there is kept in its notes.
:::

## When things go wrong

Each result is written to disk before the next step begins.

- **You close the HQ, or the computer restarts.** The flow goes on from where it was. If it was in the middle of something that reaches outside, such as sending a message, HQ cannot know whether it happened. It asks you instead of doing it twice.
- **A bot reaches the limit of your AI plan.** Its step waits, and the flow goes on when the limit ends.
- **The office is paused.** Flows wait with it, and nothing starts by itself.

Work in a flow counts like any other: the same daily runs, budget, access levels and approvals apply. A flow runs at most 200 steps and 10 flows run at once.

## The file

A flow is one file, `.maverick/office/flows/<id>.json`, to read, review and commit with your project.

```json
{
  "schema": "maverick.hq-flow/v1",
  "id": "tests-first",
  "name": "Tests first",
  "nodes": [
    { "id": "start", "type": "trigger", "config": { "kind": "commit" } },
    { "id": "tests", "type": "command", "config": { "command": "npm run test" } },
    { "id": "tell", "type": "notify", "config": { "text": "Tests fail on {{trigger.range}}" } }
  ],
  "edges": [
    { "from": "start", "to": "tests" },
    { "from": "tests", "port": "fail", "to": "tell" }
  ],
  "layout": { "start": [0, 0], "tests": [320, 0], "tell": [640, 0] }
}
```

Whether it is on, its key, its runs and your connections are not in it. They stay outside the project, in `~/.maverick/hq/`, so nothing that comes with a repository can switch a flow on. `maverick hq flows` lists the flows of a project in the terminal.
