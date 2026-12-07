const test = require('node:test');
const assert = require('node:assert/strict');

const Firebase = require('../src/firebase');
const {
    clearForMarkdown,
    buildFeedUrl,
    fetchFeed,
} = require('../src/services');

process.env.TELEGRAM_TOKEN_EN = 'test-token';
process.env.TELEGRAM_CHANNEL_EN = '12345';

test('clearForMarkdown escapes markdown-v2 special characters', () => {
    const input = 'Hello | [x]_!';
    const output = clearForMarkdown(input);

    assert.equal(output, 'Hello\n\\[x\\]\\_\\!');
});

test('buildFeedUrl combines site and language path', () => {
    const url = buildFeedUrl(
        { url: 'https://www.isa4310.com/' },
        { code: 'en', whats_new: '/whats-new/' },
        'rss/WhatsNewWebArticles/feed.xml',
    );

    assert.equal(url, 'https://www.isa4310.com/en/whats-new/rss/WhatsNewWebArticles/feed.xml');
});

test('Firebase loads empty list for null or malformed data', async () => {
    const snapshots = [null, 'not-json', { unexpected: true }];

    for (const value of snapshots) {
        const store = new Firebase('posts_en', {
            databasePath: {
                once: async () => ({ val: () => value }),
                set: async () => {},
            },
        });

        await store.getData();
        assert.deepEqual(store.alreadyParsedPosts, []);
    }
});

test('fetchFeed skips already published items', async () => {
    const sends = [];
    const writes = [];
    const added = [];
    const fakeDb = {
        alreadyParsedPosts: ['seen-guid'],
        getData: async () => {},
        isItemAlreadyParsed: (guid) => guid === 'seen-guid',
        addItem: (guid) => added.push(guid),
        writeDatabase: async () => {
            writes.push(true);
        },
    };

    const result = await fetchFeed(
        { source: { feed_end: 'rss/WhatsNewWebArticles/feed.xml' } },
        {
            code: 'en',
            whats_new: '/whats-new/',
            open_article: 'Open article',
            telegram: {
                token_env: 'TELEGRAM_TOKEN_EN',
                channel_env: 'TELEGRAM_CHANNEL_EN',
            },
        },
        'en',
        {
            createBot: () => ({
                sendMessage: async (...args) => {
                    sends.push(args);
                },
            }),
            createDatabase: () => fakeDb,
            parseFeed: async () => ({
                items: [
                    { guid: 'seen-guid', title: 'Seen', link: 'https://example.com/seen/' },
                    { guid: 'new-guid', title: 'New', link: 'https://example.com/new/' },
                ],
            }),
            sleep: async () => {},
            site: { url: 'https://www.isa4310.com/' },
            logger: { log: () => {}, error: () => {} },
        },
    );

    assert.equal(sends.length, 1);
    assert.deepEqual(added, ['new-guid']);
    assert.equal(writes.length, 1);
    assert.equal(result.feedURL, 'https://www.isa4310.com/en/whats-new/rss/WhatsNewWebArticles/feed.xml');
});

test('fetchFeed retries once after Telegram 429 and records guid only after success', async () => {
    const sends = [];
    const sleeps = [];
    const added = [];
    let attempts = 0;

    const fakeDb = {
        alreadyParsedPosts: [],
        getData: async () => {},
        isItemAlreadyParsed: () => false,
        addItem: (guid) => added.push(guid),
        writeDatabase: async () => {},
    };

    const rateLimitError = new Error('Too Many Requests');
    rateLimitError.response = {
        status: 429,
        headers: {
            'retry-after': '2',
        },
    };

    await fetchFeed(
        { source: { feed_end: 'rss/WhatsNewWebArticles/feed.xml' } },
        {
            code: 'en',
            whats_new: '/whats-new/',
            open_article: 'Open article',
            telegram: {
                token_env: 'TELEGRAM_TOKEN_EN',
                channel_env: 'TELEGRAM_CHANNEL_EN',
            },
        },
        'en',
        {
            createBot: () => ({
                sendMessage: async (...args) => {
                    sends.push(args);
                    attempts += 1;

                    if (attempts === 1) {
                        throw rateLimitError;
                    }
                },
            }),
            createDatabase: () => fakeDb,
            parseFeed: async () => ({
                items: [
                    { guid: 'retry-guid', title: 'Retry', link: 'https://example.com/retry/' },
                ],
            }),
            sleep: async (ms) => {
                sleeps.push(ms);
            },
            site: { url: 'https://www.isa4310.com/' },
            logger: { log: () => {}, error: () => {} },
        },
    );

    assert.equal(attempts, 2);
    assert.deepEqual(sleeps, [2000]);
    assert.deepEqual(added, ['retry-guid']);
    assert.equal(sends.length, 2);
});

test('fetchFeed handles statusCode 429 retry failure without losing prior writes or corrupting non-slash links', async () => {
    const sends = [];
    const sleeps = [];
    const added = [];
    const writes = [];
    let attempts = 0;

    const fakeDb = {
        alreadyParsedPosts: [],
        getData: async () => {},
        isItemAlreadyParsed: () => false,
        addItem: (guid) => added.push(guid),
        writeDatabase: async () => {
            writes.push(true);
        },
    };

    const rateLimitError = new Error('Too Many Requests');
    rateLimitError.response = {
        statusCode: 429,
        body: {
            parameters: {
                retry_after: 3,
            },
        },
    };

    await fetchFeed(
        { source: { feed_end: 'rss/WhatsNewWebArticles/feed.xml', site: { jw: { url: 'https://www.isa4310.com/', hash: 'abc/' } } } },
        {
            code: 'en',
            whats_new: '/whats-new/',
            open_article: 'Open article',
            telegram: {
                token_env: 'TELEGRAM_TOKEN_EN',
                channel_env: 'TELEGRAM_CHANNEL_EN',
            },
        },
        'en',
        {
            createBot: () => ({
                sendMessage: async (...args) => {
                    sends.push(args);
                    attempts += 1;

                    if (attempts >= 2) {
                        throw rateLimitError;
                    }
                },
            }),
            createDatabase: () => fakeDb,
            parseFeed: async () => ({
                items: [
                    { guid: 'ok-guid', title: 'OK', link: 'https://example.com/article' },
                    { guid: 'fail-guid', title: 'Fail', link: 'https://example.com/fail/' },
                ],
            }),
            sleep: async (ms) => {
                sleeps.push(ms);
            },
            logger: { log: () => {}, error: () => {} },
        },
    );

    assert.equal(attempts, 3);
    assert.deepEqual(sleeps, [3000]);
    assert.deepEqual(added, ['ok-guid']);
    assert.equal(writes.length, 1);
    assert.match(sends[0][1], /https:\/\/example\\\.com\/article%2F&rhash\\\=abc\//);
});

test('createAdminFromEnv initializes firebase-admin v14 modular app', () => {
    const prevProjectId = process.env.FIREBASE_PROJECT_ID;
    const prevFirebase = process.env.MY_FIREBASE;
    process.env.FIREBASE_PROJECT_ID = 'demo-project';
    process.env.MY_FIREBASE = JSON.stringify({ project_id: 'demo-project', client_email: 'a@b.c', private_key: 'k' });

    const calls = [];
    const fakeApp = { name: '[DEFAULT]' };
    const result = Firebase.createAdminFromEnv({
        getApps: () => [],
        cert: (sa) => ({ cert: sa }),
        initializeApp: (opts) => {
            calls.push(opts);
            return fakeApp;
        },
    });

    process.env.FIREBASE_PROJECT_ID = prevProjectId;
    process.env.MY_FIREBASE = prevFirebase;

    assert.equal(result, fakeApp);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].databaseURL, 'https://demo-project-default-rtdb.firebaseio.com/');
    assert.deepEqual(calls[0].credential, { cert: { project_id: 'demo-project', client_email: 'a@b.c', private_key: 'k' } });
});
