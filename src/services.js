let Parser = require('rss-parser');
const Firebase = require("./firebase");
const TelegramBot = require("node-telegram-bot-api");

const parser = new Parser();
const config = require('./config.json');
const SITE = config.source.site.jw;

const clearForMarkdown = (text = '') => String(text)
    .replace(/ \| /g, '\n')
    .replace(/[_*[\]()~`>#\+\-=|{}.!]/g, '\\$&');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const resolveTelegramCredentials = (currentLanguage) => {
    const tokenEnv = currentLanguage.telegram.token_env;
    const channelEnv = currentLanguage.telegram.channel_env;
    const token = process.env[tokenEnv];
    const channel = process.env[channelEnv];

    if (!token) {
        throw new Error(`Missing env var ${tokenEnv}`);
    }

    if (!channel) {
        throw new Error(`Missing env var ${channelEnv}`);
    }

    const parsedChannel = Number(channel);
    if (Number.isNaN(parsedChannel)) {
        throw new Error(`${channelEnv} must be a number`);
    }

    return {
        token,
        channel: parsedChannel,
    };
};

const buildFeedUrl = (site, currentLanguage, feedEnd) => {
    return `${site.url}${currentLanguage.code}${currentLanguage.whats_new}${feedEnd}`;
};

const normalizeLink = (link = '') => String(link).replace(/\/$/, '');

const getRateLimitRetryAfter = (error) => {
    const response = error && error.response;
    if (!response) {
        return null;
    }

    const status = response.status ?? response.statusCode;
    if (status !== 429) {
        return null;
    }

    const headerRetry = response.headers && response.headers['retry-after'];
    const bodyRetry = response.body && response.body.parameters && response.body.parameters.retry_after;
    return Number(headerRetry ?? bodyRetry ?? 0);
};

const sendUpdate = async (item, bot, telegramChannel, currentLanguage, site) => {
    const itemLink = 't.me/iv?url=' + normalizeLink(item.link) + '%2F&rhash=' + site.hash;
    const markdownV2Message = `*${clearForMarkdown(item.title)}*\n[${currentLanguage.open_article}](${clearForMarkdown(itemLink)})`;

    await bot.sendMessage(
        telegramChannel,
        markdownV2Message,
        {
            parse_mode: "MarkdownV2",
            disable_web_page_preview: false,
        },
    );
};

const fetchFeed = async function (config, currentLanguage, languageKey, deps = {}) {
    const {
        createBot = (token) => new TelegramBot(token, {polling: false}),
        createDatabase = (path) => new Firebase(path),
        parseFeed = (feedUrl) => parser.parseURL(feedUrl),
        sleep = delay,
        site = (config && config.source && config.source.site && config.source.site.jw) || SITE,
        logger = console,
    } = deps;

    const telegram = resolveTelegramCredentials(currentLanguage);
    const bot = createBot(telegram.token);
    const db = createDatabase('posts_' + languageKey);

    await db.getData();

    const feedURL = buildFeedUrl(site, currentLanguage, config.source.feed_end);
    const feed = await parseFeed(feedURL);

    try {
        for (const item of feed.items) {
            if (db.isItemAlreadyParsed(item.guid)) {
                logger.log('already parsed ' + item.title);
                continue;
            }

            try {
                logger.log('Not parsed ' + item.title);
                await sendUpdate(item, bot, telegram.channel, currentLanguage, site);
                db.addItem(item.guid);
            } catch (error) {
                const retryAfter = getRateLimitRetryAfter(error);
                if (retryAfter !== null) {
                    logger.log(`Rate limited, retrying after ${retryAfter} seconds...`);
                    if (retryAfter > 0) {
                        await sleep(retryAfter * 1000);
                    }
                    try {
                        await sendUpdate(item, bot, telegram.channel, currentLanguage, site);
                        db.addItem(item.guid);
                    } catch (retryError) {
                        logger.error('Telegram API retry failed:', retryError);
                    }
                } else {
                    logger.error('Telegram API request failed:', error);
                }
            }
        }
    } finally {
        await db.writeDatabase();
        logger.log(new Date() + ' index_ writeDatabase');
    }

    return {
        feedURL,
        publishedCount: db.alreadyParsedPosts.length,
    };
};

module.exports = {
    clearForMarkdown,
    buildFeedUrl,
    resolveTelegramCredentials,
    fetchFeed,
};
