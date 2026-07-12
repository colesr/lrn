// storage.js — local-first persistence layer (localStorage) for decks and cards.
// This is the source of truth when offline; sync.js reconciles it with the server.

const DECKS_KEY = 'lrn:decks';
const CARDS_KEY = 'lrn:cards';
const AUTH_KEY = 'lrn:auth';
const LAST_SYNC_KEY = 'lrn:lastSync';

export function uuid() {
    return crypto.randomUUID();
}

export function nowIso() {
    return new Date().toISOString();
}

function readJson(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

function writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
}

// --- Decks ---

export function getDecks() {
    return readJson(DECKS_KEY, []).filter((d) => !d.deletedAt);
}

export function getAllDecksRaw() {
    return readJson(DECKS_KEY, []);
}

export function saveDecksRaw(decks) {
    writeJson(DECKS_KEY, decks);
}

export function getDeck(id) {
    return getAllDecksRaw().find((d) => d.id === id) || null;
}

export function createDeck(name) {
    const decks = getAllDecksRaw();
    const deck = { id: uuid(), name, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null };
    decks.push(deck);
    saveDecksRaw(decks);
    return deck;
}

export function renameDeck(id, name) {
    const decks = getAllDecksRaw();
    const deck = decks.find((d) => d.id === id);
    if (!deck) return null;
    deck.name = name;
    deck.updatedAt = nowIso();
    saveDecksRaw(decks);
    return deck;
}

export function deleteDeck(id) {
    const decks = getAllDecksRaw();
    const deck = decks.find((d) => d.id === id);
    if (!deck) return;
    deck.deletedAt = nowIso();
    deck.updatedAt = nowIso();
    saveDecksRaw(decks);

    const cards = getAllCardsRaw();
    cards.forEach((c) => {
        if (c.deckId === id && !c.deletedAt) {
            c.deletedAt = nowIso();
            c.updatedAt = nowIso();
        }
    });
    saveCardsRaw(cards);
}

// --- Cards ---

export function getAllCardsRaw() {
    return readJson(CARDS_KEY, []);
}

export function saveCardsRaw(cards) {
    writeJson(CARDS_KEY, cards);
}

export function getCardsForDeck(deckId) {
    return getAllCardsRaw().filter((c) => c.deckId === deckId && !c.deletedAt);
}

export function createCard(deckId, front, back) {
    const cards = getAllCardsRaw();
    const card = {
        id: uuid(),
        deckId,
        front,
        back,
        interval: 0,
        repetition: 0,
        easeFactor: 2.5,
        dueDate: nowIso().slice(0, 10),
        createdAt: nowIso(),
        updatedAt: nowIso(),
        deletedAt: null,
    };
    cards.push(card);
    saveCardsRaw(cards);
    return card;
}

export function updateCardContent(id, front, back) {
    const cards = getAllCardsRaw();
    const card = cards.find((c) => c.id === id);
    if (!card) return null;
    card.front = front;
    card.back = back;
    card.updatedAt = nowIso();
    saveCardsRaw(cards);
    return card;
}

export function deleteCard(id) {
    const cards = getAllCardsRaw();
    const card = cards.find((c) => c.id === id);
    if (!card) return;
    card.deletedAt = nowIso();
    card.updatedAt = nowIso();
    saveCardsRaw(cards);
}

export function saveCardReview(id, updates) {
    const cards = getAllCardsRaw();
    const card = cards.find((c) => c.id === id);
    if (!card) return null;
    Object.assign(card, updates, { updatedAt: nowIso() });
    saveCardsRaw(cards);
    return card;
}

export function getDueCards(deckId) {
    const today = nowIso().slice(0, 10);
    return getCardsForDeck(deckId).filter((c) => c.dueDate <= today);
}

// --- Auth / sync bookkeeping ---

export function getAuth() {
    return readJson(AUTH_KEY, null);
}

export function setAuth(auth) {
    if (auth) writeJson(AUTH_KEY, auth);
    else localStorage.removeItem(AUTH_KEY);
}

export function getLastSync() {
    return localStorage.getItem(LAST_SYNC_KEY);
}

export function setLastSync(timestamp) {
    localStorage.setItem(LAST_SYNC_KEY, timestamp);
}
