# pg-checknet

A neural network that lives inside a Postgres `CHECK` constraint.

![Terminal demo: Postgres accepts a normal comment and rejects a spam comment with a CHECK constraint error](docs/demo.gif)

**[Try it in your browser](https://trapa-eureka.github.io/pg-checknet/)**, with a real Postgres and nothing to install.

pg-checknet compiles a tiny trained model into plain SQL. Postgres scores each
row on `INSERT` and `UPDATE`. There is no extension, no API call and no
inference server.

```sh
npx pg-checknet --help
```

It needs Node.js 22 or later. It only prints SQL and never connects to your database.

## Use it

Start in score mode. It stores what the model needs, and rejects nothing.

```sh
npx pg-checknet generate --table comments --column body -o score.sql
psql "$DATABASE_URL" -f score.sql
```

Look at what it would reject. The exact query is printed at the end of the file.

```sql
select * from comments where comments_spam_score(checknet_features) >= 0.2889;
```

If you agree with it, turn on the constraint. You can undo everything at any time.

```sh
npx pg-checknet enforce --table comments -o enforce.sql
npx pg-checknet remove  --table comments -o remove.sql
```

Try a text without a database:

```sh
npx pg-checknet test "FREE prize! Call 0900123456"
```

Run `npx pg-checknet --help` for all options, including your own `model.json`.

## Handle the rejection in your app

A blocked row fails with SQLSTATE `23514`. Do not lose the user's text:

```ts
try {
  await db.query("insert into comments (body) values ($1)", [body]);
} catch (e) {
  if (e.code === "23514" && e.constraint === "looks_like_spam") {
    return { status: 422, message: "This looks like spam. Please edit it and try again.", body };
  }
  throw e;
}
```

## How it works

1. A stored generated column turns the text into 69 zeros and ones: 64 words and
   5 patterns, such as links or long numbers.
2. The `CHECK` holds the network itself, written out as arithmetic: 69 inputs,
   8 hidden neurons, 1 output.

Python, JavaScript and Postgres scores agree to within 1e-9.

## How good is it?

Mean over 10 random splits of the SMS Spam Collection:

| Model | Spam caught | Ham wrongly rejected |
| --- | --- | --- |
| `spam-en` (neural network) | 90.5% | 0.28% |
| `spam-en-linear` (no hidden layer) | 87.9% | 0.18% |

The plain linear model is almost as good and faster. The network is here because
it fits, not because you need it. These are old English SMS messages, so check
score mode on your own data first. Details: [training/README.md](training/README.md).

## What it costs

Postgres 18.7, one run on a cloud machine. Compare the rows, not the absolute numbers.

| Setup | Text length | One row per `INSERT` | 1,000 rows per `INSERT` |
| --- | --- | --- | --- |
| No constraint | 1,000 | 0.44 ms | 0.006 ms/row |
| Score mode | 1,000 | 3.04 ms | 1.590 ms/row |
| Reject mode | 1,000 | 6.25 ms | 1.599 ms/row |
| Reject mode, linear | 1,000 | 3.59 ms | 1.777 ms/row |
| No constraint | 10,000 | 0.66 ms | 0.042 ms/row |
| Reject mode | 10,000 | 13.19 ms | 8.467 ms/row |

Run `scripts/bench.mjs` to measure your own server.

## Know before you use it

- **It is a first filter, not security.** Anyone who can read the schema can read
  the weights, and simple misspellings get through.
- **It can block real people.** That is why score mode is the default.
- **Adding it rewrites and locks the table.** Plan for this on a large table.
- **Old spam rows stay, but you cannot update them** while the constraint is on.
- **Only the first 10,000 characters are read.** Change this with `--max-chars`.
- **`NULL` passes.** Add `NOT NULL` if you need it.

Tested on Postgres 14 to 19.

## Development

```sh
npm install
npm test                                   # in-process Postgres (PGlite)
npm run check                              # everything, on Postgres 14 to 19
npm run build:demo                         # refresh the data for the browser demo
```

`npm run check` downloads free Postgres builds into `.cache/` and needs no Docker.
Run it before every release. There is no hosted CI.

The roadmap is in [docs/PLAN.md](docs/PLAN.md).

## License

Code: MIT. The bundled models were trained on the
[SMS Spam Collection](https://doi.org/10.24432/C5CC84) by Tiago Almeida and
J. M. Hidalgo, CC BY 4.0.
