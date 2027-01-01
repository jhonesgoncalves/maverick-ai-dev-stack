# Connections

<p class="mv-kicker">WHERE FLOWS SEND AND READ</p>

A connection is a key you give once and use in any [flow](./flows.md). Press **Flows**, then **Connections**, and choose a service. Each one says where to find its key.

<LensShot src="hq-connections" caption="Choose a service, paste its key and test it." />

| Service | What a flow can do with it |
|---|---|
| Slack, Discord, Microsoft Teams | Send a message to a channel |
| Telegram | Send you a message, and start flows when you write |
| [ntfy](https://ntfy.sh) | Send a notification to your phone |
| E-mail, through [Resend](https://resend.com) | Send an e-mail |
| GitHub | Create an issue, comment, list open issues |
| GitLab, Linear, Jira | Create an issue |
| Notion | Create a page |
| Airtable | Add a record |
| Any other API | Call it with your key, from a **Call an address** step |

**Save and test** asks the service who you are. Services that can only receive, such as a Slack webhook, get a short test message instead.

Pull requests do not need a connection: **Use a change** uses the `gh` or `glab` command and your own sign-in.

## Telegram

Write to your bots from your phone:

1. In Telegram, talk to **@BotFather**, send `/newbot` and copy the token.
2. Connect Telegram in the HQ with that token.
3. Send any message to your new bot, then press **Find my chat** and choose your name.
4. Add **Ask from your phone** from the library and turn it on. If you gave the connection another name, choose it in the first and the last step.

Only the chat you chose is listened to. Your computer asks Telegram for new messages about three times a minute, so no port is opened to the internet.

## Your keys

- They are stored outside your project, in `~/.maverick/hq/`, in a file only your user can read. It is not encrypted: a program that runs as you, which includes a bot with full access, could read it.
- The page never receives a key back. To change one, type the new one.
- A key goes only to the address of its service. Change the address and HQ asks for the key again.
- Keys are never in a flow, a bot's instructions, a run or a log. If a service or a bot repeats a key, it is removed from the result.
- They belong to the folder of the project. If you move the folder, connect again.

## Calling an address

**Call an address** takes public `http` and `https` addresses. The server has to be written out in the step; results of other steps can only go after it. Addresses on your machine or your network are refused, so that a flow cannot be used to reach them. To call one of your own services, make a connection of the kind **Any other API** and turn on **It is on my machine or my network**.

An answer can have up to 2 MB and take up to 30 seconds. An answer that is not a success makes the step fail, with what the service said.
