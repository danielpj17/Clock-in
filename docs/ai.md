# Using Clock In with an AI assistant

Create one key per assistant in **Settings > AI keys**, so you can revoke them separately.

| Access | The assistant can |
|---|---|
| Read only | see your status, shifts, hours, pay and rate |
| Can edit | also clock in/out, add shifts, and change a shift's start, end or description |

No key can delete shifts, change settings or your rate, or manage keys. Treat every key,
link and header like a password: whoever has it has that access until you revoke it.

## Claude

Use a **Can edit** key and add a custom connector (claude.ai: Settings > Connectors):

- URL: `https://<app>/api/mcp`
- Request header: `Authorization` = `Bearer <key>`

On a Team or Enterprise plan, an owner of the organization may have to add it, and the key
may then be shared with everyone who can use the connector. Check that before adding it.

Claude Code: `claude mcp add --transport http clock-in https://<app>/api/mcp --header "Authorization: Bearer <key>"`

## Assistants that use a web browser

Give a **Can edit** key's sign-in link, `https://<app>/#secret=<key>`. It opens the app signed
in with that key, so the assistant edits shifts and copies the report the way you would.

## Assistants that can only open links

Give a **Read only** key's private link, `https://<app>/api/ai?token=<key>`. It's view-only.

## Things to ask

- "I'm still clocked in, but I actually started at 9:15. Fix it."
- "Change this morning's shift to end at 11:40 and say I worked on the Capex file."
- "Check whether the last pay period is in my timesheet spreadsheet, and add it if not."

For the spreadsheet, the assistant looks for a tab named after the most recent finished pay
period (`11/28-12/11`). If it's missing, it adds one at the front and pastes the same report
that **Copy for Google Sheets** copies into A1. The assistant needs its own access to the
spreadsheet. If you edit a shift after its period was added, the tab won't update by itself.
