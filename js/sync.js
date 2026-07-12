// sync.js — reconciles local-first storage with the remote lrn-api backend.
// Strategy: push all local changes since the last sync, then pull anything
// newer from the server, merging by last-write-wins by updatedAt.

import * as store from './storage.js';
import * as api from './api.js';

function mergeIncoming(localRaw, incoming, saveFn) {
    const byId = new Map(localRaw.map((r) => [r.id, r]));
    incoming.forEach((remote) => {
        const local = byId.get(remote.id);
        if (!local || remote.updatedAt > local.updatedAt) {
            byId.set(remote.id, remote);
        }
    });
    saveFn([...byId.values()]);
}

export async function runSync() {
    const auth = store.getAuth();
    if (!auth) return { skipped: true };

    const since = store.getLastSync();
    const decks = store.getAllDecksRaw();
    const cards = store.getAllCardsRaw();

    const result = await api.sync(auth.token, { since, decks, cards });

    mergeIncoming(store.getAllDecksRaw(), result.decks, store.saveDecksRaw);
    mergeIncoming(store.getAllCardsRaw(), result.cards, store.saveCardsRaw);
    store.setLastSync(result.serverTime);

    return { skipped: false, deckCount: result.decks.length, cardCount: result.cards.length };
}
