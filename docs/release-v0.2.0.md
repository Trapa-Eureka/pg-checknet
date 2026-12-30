**Four more languages, Oracle, and training on your own data.**

## New

- **Korean, Chinese, Japanese and Spanish models**: `--model spam-ko`, `spam-zh`, `spam-ja`, `spam-es`.
  Use `--suffix` to put several on one table.
- **Oracle**: `--db oracle`. Tested on Oracle Database Free.
- **Train on your own CSV**, with no network: `training/train_custom.py`.
- **Guide for closed networks**: [English](https://github.com/Trapa-Eureka/pg-checknet/blob/main/docs/offline.md),
  [한국어](https://github.com/Trapa-Eureka/pg-checknet/blob/main/docs/offline.ko.md).
- **Browser demo**: https://trapa-eureka.github.io/pg-checknet/

## Please read

- **The four new models are starters.** They learned mostly from examples written for this
  project. Use score mode first, and train on your own data when you can.

  | Model | Real scam messages caught | Real normal text wrongly rejected |
  | --- | --- | --- |
  | `spam-ko` | 11 of 27 | 0.36% |
  | `spam-zh` | 25 of 105 | 0.30% |
  | `spam-ja` | 60 of 73 | 0.37% |
  | `spam-es` | 1,139 of 1,397 | 0.44% |

- **Tibero is not tested.** `--db tibero` writes nearly the same SQL as Oracle, but nobody has
  run it on a Tibero server. If you have one, please tell us how it went.

## Changes for v0.1 users

Nothing breaks. The English models are the same, and SQL you already applied keeps working.

Tested on Postgres 14 to 19 and Oracle Database Free.
