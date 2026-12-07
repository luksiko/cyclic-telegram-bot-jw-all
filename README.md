# Telegram RSS Bot

Node.js bot that reads RSS feeds and publishes new items to Telegram channels. The current entrypoint is [`src/index.js`](./src/index.js).

## Setup

```bash
npm install
cp .env.example .env
```

Fill in these variables in `.env`:

- `FIREBASE_PROJECT_ID`
- `MY_FIREBASE`
- `TELEGRAM_TOKEN_EN`
- `TELEGRAM_CHANNEL_EN`
- `TELEGRAM_TOKEN_RU`
- `TELEGRAM_CHANNEL_RU`
- `TELEGRAM_TOKEN_TJ`
- `TELEGRAM_CHANNEL_TJ`

`MY_FIREBASE` must contain the Firebase service account JSON as a single line string.

## Run

```bash
npm start
```

## Test

```bash
npm test
```

## Docker

```bash
docker build -t telegram-rss-bot .
docker run --env-file .env telegram-rss-bot
```

## Notes

- Published GUIDs are stored in Firebase Realtime Database under `posts_<language>`.
- The bot reads its Telegram credentials from env variables, not from committed JSON files.
- The app uses a single config-driven startup path in `src/index.js`; the old per-language entrypoints were removed.
