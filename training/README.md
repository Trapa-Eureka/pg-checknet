# Training

```sh
pip install -r training/requirements.txt
python training/fetch_data.py
python training/train.py
```

This writes `models/spam-en.json` (69 inputs, 8 hidden neurons, 1 output) and
`models/spam-en-linear.json` (logistic regression on the same inputs).

## Is the neural network better?

Mean over 10 random splits (± standard deviation), near-duplicates removed:

| Model | Spam caught | Ham wrongly rejected |
| --- | --- | --- |
| spam-en | 90.5% (±2.6) | 0.28% (±0.21) |
| spam-en-linear | 87.9% (±3.5) | 0.18% (±0.11) |

The network catches a little more spam and also makes a few more mistakes. On
this data that is a trade-off, not a clear win.

These are short English SMS messages from 2011 or earlier. Expect different
numbers on comments, forms or other languages.

## Korean, Chinese, Japanese and Spanish

```sh
python training/train_languages.py --fetch
```

Each model picks its 64 pieces of text by itself: words in Spanish, and runs of 2 to 4
characters in the other three. Chinese pieces match both simplified and traditional
writing. `training/sources.py` lists every data source, its licence, and whether it is
used to train or only to measure. The threshold is set on half of the normal text and
measured on the other half.

To train on your own CSV, see [docs/offline.md](../docs/offline.md).

## `model.json`

| Field | Meaning |
| --- | --- |
| `features` | `word` (whole word), `latin-word` (whole word, accents ignored), `substring` (any of a few exact texts) or `regex` (case-sensitive). Each gives 0 or 1 |
| `layers` | At most one hidden `relu` layer, then a `linear` layer with one output |
| `threshold` | A raw score at or above this value is spam |

`training/model.py` is the reference scorer.

## Data

SMS Spam Collection by Tiago Almeida and J. M. Hidalgo (2011), UCI Machine
Learning Repository, [doi:10.24432/C5CC84](https://doi.org/10.24432/C5CC84),
CC BY 4.0. Used for English. The messages are not stored in this repository.
