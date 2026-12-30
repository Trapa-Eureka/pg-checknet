# Use without internet access

pg-checknet works in a closed network. The database needs nothing but SQL, and
the tools below run with no network. (한국어: [offline.ko.md](offline.ko.md))

## What to carry in

| You want to | Bring |
| --- | --- |
| Use a bundled model | One generated `.sql` file |
| Generate SQL inside | Node.js 22 or later, and `npm pack pg-checknet` (one `.tgz`, no dependencies) |
| Train on your own data | Python 3, this repository, and the packages from `pip download -r training/requirements.txt` |

`pip download` must run on the same operating system and Python version as the
closed machine.

```sh
npm install -g ./pg-checknet-0.2.0.tgz --offline
pip install --no-index --find-links ./wheels -r training/requirements.txt
```

## Train on your own data

The bundled models look for spam from the public internet. In a closed network
your own examples matter more: urgent tickets, misplaced documents, and so on.

```sh
python training/train_custom.py --data tickets.csv --lang ko \
  --text body --label kind --positive urgent --out urgent-ko.json
pg-checknet generate --db oracle --table TICKETS --column BODY --model ./urgent-ko.json -o score.sql
```

- Use at least a few hundred rows of each kind. The command stops below 50.
- For older Korean files, add `--encoding cp949`.
- It prints how the model did on rows it never saw. Read that before you use it.

## Before you turn on reject mode

- **Rejected text can end up in the database log.** Postgres writes part of the
  failing row to its log by default. Check this first if the text is sensitive.
- **This is not a data loss prevention tool.** Changing a few letters gets past it.
- For data with a fixed format, such as ID numbers, a plain regular expression in a
  `CHECK` is more exact.

## A language model server (guide only)

pg-checknet does not include or need a language model server, and none of this
has been built or tested. This is how one would fit in.

A `CHECK` cannot call a server: it must give the same answer every time, with no
network. So a server works beside the database, never inside the rule.

```
new row -> CHECK (instant, always on) -> clear spam: rejected
                                      -> stored with a score
stored rows with a score near the limit -> review job -> language model server -> label
labels -> train_custom.py -> new model.json -> new SQL
```

1. **Labels for training.** The server labels old rows. A person checks a sample,
   then `train_custom.py` makes the small model.
2. **A second look.** A scheduled job picks stored rows with a score near the limit
   and asks the server. If the server is down, the database keeps working.

Choosing one:

- **Server.** llama.cpp, Ollama and vLLM can all run on your own machine and offer an
  OpenAI-style HTTP API. Write the job against that API and you can change servers later.
- **Model.** Check three things: the licence allows your use, it handles your
  language, and its weight file fits in memory with room to spare.
- **Machine.** Without a GPU, use a small model and run the job at night. Measure
  rows per minute on your own data before you buy anything.
- **Carrying it in.** Bring the server program and the weight file, and compare
  checksums on both sides.
- **Safety.** Text in a row can contain instructions aimed at the model. Accept only
  a fixed answer such as `spam` or `normal`, and give the job no other rights.
