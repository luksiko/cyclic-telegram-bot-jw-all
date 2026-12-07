const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
require('dotenv').config();

const normalizeStoredPosts = (value) => {
    if (!value) {
        return [];
    }

    if (Array.isArray(value)) {
        return value.filter((item) => typeof item === 'string' && item.length > 0);
    }

    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            if (Array.isArray(parsed)) {
                return parsed.filter((item) => typeof item === 'string' && item.length > 0);
            }
        } catch (error) {
            return [];
        }
    }

    return [];
};

const createAdminFromEnv = (firebaseAppApi = { initializeApp, getApps, cert }) => {
    const existingApps = firebaseAppApi.getApps();
    if (existingApps.length > 0) {
        return existingApps[0];
    }

    const rawFirebase = process.env.MY_FIREBASE;
    const projectId = process.env.FIREBASE_PROJECT_ID;

    if (!rawFirebase || !projectId) {
        throw new Error('Missing FIREBASE_PROJECT_ID or MY_FIREBASE');
    }

    let serviceAccount;
    try {
        serviceAccount = JSON.parse(rawFirebase);
    } catch (error) {
        throw new Error('MY_FIREBASE must contain valid JSON');
    }

    return firebaseAppApi.initializeApp({
        credential: firebaseAppApi.cert(serviceAccount),
        databaseURL: `https://${projectId}-default-rtdb.firebaseio.com/`,
        authDomain: `${projectId}.firebaseapp.com`,
    });
};

class Firebase {
    constructor(path, options = {}) {
        this.databasePath = options.databasePath || null;
        this.app = options.app || null;

        if (!this.databasePath) {
            this.app = this.app || createAdminFromEnv();
            this.databasePath = getDatabase(this.app).ref(path);
        }

        this.alreadyParsedPosts = [];
        this.initialized = false;
        this.initPromise = null;
    }

    async init() {
        if (this.initialized) {
            return this.alreadyParsedPosts;
        }

        if (!this.initPromise) {
            this.initPromise = this.load();
        }

        return this.initPromise;
    }

    async load() {
        const snapshot = await this.databasePath.once('value');
        this.alreadyParsedPosts = normalizeStoredPosts(snapshot.val());
        this.initialized = true;
        return this.alreadyParsedPosts;
    }

    async getData() {
        return this.init();
    }

    async writeDatabase() {
        await this.init();
        await this.databasePath.set(JSON.stringify(this.alreadyParsedPosts));
        return this.alreadyParsedPosts;
    }

    isItemAlreadyParsed(guid) {
        return this.alreadyParsedPosts.includes(guid);
    }

    addItem(guid) {
        if (!this.isItemAlreadyParsed(guid)) {
            this.alreadyParsedPosts.push(guid);
        }
    }
}

module.exports = Firebase;
module.exports.normalizeStoredPosts = normalizeStoredPosts;
module.exports.createAdminFromEnv = createAdminFromEnv;
