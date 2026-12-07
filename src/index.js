process.env.NTBA_FIX_319 = 1;

require('dotenv').config();
const http = require('http');
const config = require('./config.json');
const { fetchFeed } = require("./services");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const startStatusMonitor = (port) => {
    return http.createServer((req, res) => {
        res.writeHead(200);
        res.end('ok');
    }).listen(port);
};

async function processLanguages() {
    const languages = Object.entries(config.source.languages);
    const errors = [];

    for (const [index, [languageKey, currentLanguage]] of languages.entries()) {
        try {
            await fetchFeed(config, currentLanguage, languageKey);
        } catch (error) {
            console.error(`Failed to process language "${languageKey}":`, error);
            errors.push(error);
        }

        const delayBetweenLanguages = Number(config.source.send_interval || 0);
        if (index < languages.length - 1 && delayBetweenLanguages > 0) {
            await sleep(delayBetweenLanguages);
        }
    }

    if (errors.length === languages.length && languages.length > 0) {
        throw errors[0];
    }
}

async function main() {
    const port = process.env.PORT || config.status_monitor_port;
    if (port) {
        startStatusMonitor(port);
    }

    await processLanguages();
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
