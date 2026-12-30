# Roadmap

Each step must meet its "done" test before the next one starts.

Status: steps 1 to 5 are written and pass locally on Postgres 14 to 19. Tests run locally
with `npm run check`. There is no hosted CI.
Step 6 is done: v0.1.0 is on GitHub and npm. Step 7 is written: `docs/index.html`.

| Step | Work | Done when |
| --- | --- | --- |
| 1. Repository | Layout, license, smoke test | The smoke test passes on a clean clone |
| 2. Model | Clean data, training script, `model.json` format | Same seed gives the same model, with a logistic regression comparison |
| 3. Compiler | `model.json` to SQL, with safe quoting | Python and Postgres scores differ by at most 1e-9, and every decision matches |
| 4. CLI | `generate` (score or reject mode), `test`, `remove` | One command applies to a new database, one removes it |
| 5. Verification | Postgres 14-19, dump and restore, nulls, long text, existing rows | `npm run check` passes on every version |
| 6. Release | README, demo GIF, public repo, npm, v0.1.0 | A new machine can reject one spam row using only the README |
| 7. Browser demo | PGlite on GitHub Pages | Typing a message shows the real database error |

## Design decisions

- A stored generated column computes the features. The `CHECK` computes the network.
- One hidden layer only: a Postgres generated column cannot read another generated column.
- Score mode is the default. Reject mode is opt-in, because a false positive loses a user's text.
- Out of scope for v0.1: Tagalog models, SQLite, MySQL, dashboards.

## v0.2

| Step | State |
| --- | --- |
| Korean, Chinese, Japanese and Spanish starter models | Done |
| Train on your own CSV, offline | Done |
| Oracle | Passes on Oracle Database Free (`npm run test:oracle`). Speed not measured yet (`npm run bench:oracle`) |
| Tibero | Written, not tested. Needs someone with a Tibero server |
| Language model server | Guide only, in `docs/offline.md` |
