# Connecting AI assistants (MCP)

Mealy runs a [Model Context Protocol](https://modelcontextprotocol.io) server,
so an AI assistant can read and change a household's recipes, meal plan and
shopping lists. Grok, Claude, ChatGPT, Cursor and anything else that speaks
MCP over HTTP can use it.

An assistant always acts as one person, with the access that person has in
the app. It cannot invite or remove anyone, leave a household or delete an
account. Those tools do not exist.

## The address

HTTP actions are served from the Convex deployment's `.convex.site` host:

| Deployment  | MCP server address                              |
| ----------- | ----------------------------------------------- |
| Production  | `https://admired-rabbit-570.convex.site/mcp`    |
| Development | `https://ceaseless-puffin-932.convex.site/mcp`  |

The Household screen shows the right one under "AI assistants", with a Copy
button.

## Signing in

There are two ways in. The endpoint accepts either, and the tools behave the
same whichever was used.

**OAuth.** Clients that support MCP's OAuth flow only need the address. They
get a 401 that points at
`/.well-known/oauth-protected-resource/mcp`, which names Clerk as the
authorisation server. The client registers itself with Clerk, sends the
person to Clerk's consent screen, and comes back with an access token. The
endpoint asks Clerk's API whether that token is still good on every request.
claude.ai and ChatGPT connectors work this way. This needs the Clerk setup in
[`DEPLOYMENT.md`](DEPLOYMENT.md#mcp-endpoint).

Someone can hold a Clerk account without ever having opened Mealy, and the
app is what makes their household on that first visit. Until then every tool
answers with a message asking them to open Mealy once. A tool never makes a
household itself, since it has no name to give it.

**Personal access tokens.** For clients that take a header instead, make a
token on the Household screen and send it as
`Authorization: Bearer mealy_pat_...`. A token is shown once. Mealy stores
only its SHA-256 hash, the name it was given, and when it was made and last
used. Revoking it on the Household screen stops it on the next request.
Deleting the account deletes its tokens.

### Examples

Claude Code:

```bash
claude mcp add --transport http mealy \
  https://admired-rabbit-570.convex.site/mcp \
  --header "Authorization: Bearer mealy_pat_..."
```

Clients configured with JSON (Cursor and most others) take something like:

```json
{
  "mcpServers": {
    "mealy": {
      "url": "https://admired-rabbit-570.convex.site/mcp",
      "headers": { "Authorization": "Bearer mealy_pat_..." }
    }
  }
}
```

For Grok, add a remote MCP server with the address above, and give it the
token as a bearer token or an `Authorization` header, whichever its settings
ask for.

## Tools

| Tool                                  | What it does                         |
| ------------------------------------- | ------------------------------------ |
| `get_household`                       | Name, members, units, shops, aisles  |
| `list_recipes`                        | Every recipe, without the method     |
| `get_recipe`                          | One recipe in full                   |
| `create_recipe`                       | Add a recipe                         |
| `update_recipe`                       | Replace a recipe                     |
| `import_recipe_from_url`              | Read a recipe page and save it       |
| `delete_recipe`                       | Delete a recipe and its plan entries |
| `list_linked_recipes`                 | What linked kitchens share with you  |
| `get_linked_recipe`                   | One of those recipes in full         |
| `copy_linked_recipe`                  | Copy one into your own recipes       |
| `get_meal_plan`                       | Meals between two dates              |
| `plan_meal`                           | Put a recipe on a day                |
| `update_planned_meal`                 | Move, resize or swap a meal          |
| `remove_planned_meal`                 | Take a meal off the plan             |
| `list_shopping_lists`                 | Every list with its counts           |
| `get_shopping_list`                   | One list with its items              |
| `create_shopping_list`                | Start an empty list                  |
| `generate_shopping_list_from_plan`    | Lists from a date range              |
| `generate_shopping_list_from_recipes` | Lists from chosen recipes            |
| `rename_shopping_list`                | Rename a list                        |
| `delete_shopping_list`                | Delete a list                        |
| `add_shopping_list_item`              | Add an item                          |
| `update_shopping_list_item`           | Change an item                       |
| `check_shopping_list_item`            | Tick or untick an item               |
| `remove_shopping_list_item`           | Remove an item                       |
| `clear_checked_items`                 | Remove every ticked item             |

Each tool carries MCP's `readOnlyHint` and `destructiveHint` annotations, so
a client that asks before destructive calls knows which ones those are.

## How it works

`convex/http.ts` routes `/mcp` to `convex/mcp.ts`. That file authenticates
the request, works out which Clerk user it is for, and answers one JSON-RPC
message per POST. The protocol itself lives in `convex/lib/mcp.ts`, which has
no Convex imports and is unit tested on its own.

A tool does not reimplement anything. Every function it calls is declared
with `householdMutation` or `householdQuery` from `convex/lib/functions.ts`.
Each of those is registered twice: a public function the app calls, which
takes the user from the Clerk session, and an internal `...ForUser` twin
that takes the user id as an argument. The MCP endpoint calls the twin. So a
tool and a button run the same handler with the same household checks, and
neither can drift from the other.

The acting user is written into the arguments after the model's own, so
nothing a model sends can replace it. Convex rejects arguments a function
does not declare. `convex/__tests__/mcp.test.ts` covers both, along with
household isolation, revocation and account deletion.

To add a tool, convert the function it needs to `householdMutation` or
`householdQuery` if it is not one already. Export the `forUser` twin as
`<name>ForUser`, then add an entry to `TOOLS` in `convex/mcp.ts`.

## Limits

- The server is stateless. There are no sessions and no server-sent event
  stream: a `GET` is a 405, and every answer comes back on its `POST`.
  Batched JSON-RPC requests are refused.
- Tools only. There are no MCP resources or prompts.
- `import_recipe_from_url` reads schema.org Recipe data and nothing else.
  Some publishers, AllRecipes and Serious Eats among them, refuse automated
  readers, and the tool says so rather than getting round it.
- Every OAuth request makes a call to Clerk's API, which adds latency.
  Personal access tokens are checked against the database instead.
- Importing shares the household's allowance with the app: 30 in a burst,
  then one every two minutes. Nothing else has a rate limit beyond what
  Convex and Clerk impose.
- An assistant can read and copy linked kitchens' recipes, but it cannot
  link or unlink kitchens, star a recipe, or change who sees one. Those
  stay in the app.
- Dates are `YYYY-MM-DD` with no time zone. The assistant has to know what
  day it is where the household is.
- Generated list quantities are in grams, millilitres or a count. Volume and
  mass are never converted into one another, so one ingredient can appear
  twice.
