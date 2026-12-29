# pg-checknet

A neural network that lives inside a Postgres `CHECK` constraint.

> Work in progress. Nothing to install yet.

The goal is a small CLI that compiles a tiny trained model into one plain SQL
migration. Postgres then scores each row on `INSERT` and can reject spam by
itself: no extension, no API call, no inference server.

See [docs/PLAN.md](docs/PLAN.md) for the roadmap.

## Development

```sh
npm install
npm test
npm run build
```

## License

MIT
