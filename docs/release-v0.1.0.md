# v0.1.0 release notes (draft)

> Not released yet. Remove this block and the checklist before publishing.

**A neural network that lives inside a Postgres `CHECK` constraint.**

pg-checknet turns a small trained model into plain SQL. Postgres then scores
each row by itself and can reject spam on `INSERT`. It needs no extension, no
API call and no inference server.

## What is in it

- **Score mode (default).** Stores what the model needs. Rejects nothing.
- **Reject mode.** Blocks rows that look like spam, with SQLSTATE `23514`.
- **`remove`.** Takes everything out again and leaves your data alone.
- **`test`.** Scores a text without a database.
- **Two English models.** A neural network (69 inputs, 8 hidden neurons) and a
  linear model.
- **Your own model.** Train one with the included script, or pass a `model.json`.

## What to expect

Mean over 10 random splits of the SMS Spam Collection:

| Model | Spam caught | Ham wrongly rejected |
| --- | --- | --- |
| `spam-en` | 90.5% | 0.28% |
| `spam-en-linear` | 87.9% | 0.18% |

The linear model is almost as good, and faster. These are old English SMS
messages, so check score mode on your own data first.

## Known limits

- It is a first filter, not a security feature.
- Adding it rewrites and locks the table.
- While the constraint is on, you cannot update old spam rows.
- It supports one hidden layer at most.
- English only.

Tested on Postgres 14 to 19. Node.js 22 or later is needed to generate the SQL.

## Checklist before publishing

- [x] `npm run check` passes on Postgres 14 to 19, including dump and restore
- [ ] Repository is public
- [ ] `package.json`: version `0.1.0`, `private` removed
- [ ] README: "Not on npm yet" note replaced with `npx pg-checknet`
- [ ] Package published to npm and tried on a clean machine
- [ ] Tag `v0.1.0` created and these notes used as the GitHub release text
