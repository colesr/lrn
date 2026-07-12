// app.js — application entry point: view routing, rendering, and event wiring.

import * as store from './storage.js';
import * as sm2 from './sm2.js';
import * as api from './api.js';
import { runSync } from './sync.js';

const views = ['decks', 'deck', 'study', 'account'];
let currentDeckId = null;
let studyQueue = [];
let studyIndex = 0;
let studyRevealed = false;

// --- Toast ---

let toastTimer = null;
function toast(message, type = '') {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.className = `toast ${type}`.trim();
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

// --- View routing ---

function showView(name) {
    views.forEach((v) => {
        document.getElementById(`view-${v}`).hidden = v !== name;
    });
    document.querySelectorAll('nav a').forEach((a) => a.classList.remove('active'));
    if (name === 'decks') document.querySelector('[data-nav="decks"]').classList.add('active');
    if (name === 'account') document.getElementById('nav-account').classList.add('active');

    if (name === 'decks') renderDeckGrid();
    if (name === 'account') renderAccountView();
}

document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (e) => {
        e.preventDefault();
        showView(el.dataset.nav);
    });
});

// --- Deck list ---

function renderDeckGrid() {
    const grid = document.getElementById('deck-grid');
    const decks = store.getDecks();
    document.getElementById('decks-empty-hint').hidden = decks.length > 0;
    grid.innerHTML = '';

    decks.forEach((deck) => {
        const cards = store.getCardsForDeck(deck.id);
        const due = store.getDueCards(deck.id).length;

        const card = document.createElement('div');
        card.className = 'deck-card';
        card.innerHTML = `
            <h3></h3>
            <p class="deck-meta"></p>
            <span class="deck-due-badge ${due === 0 ? 'none-due' : ''}"></span>
        `;
        card.querySelector('h3').textContent = deck.name;
        card.querySelector('.deck-meta').textContent = `${cards.length} card${cards.length === 1 ? '' : 's'}`;
        card.querySelector('.deck-due-badge').textContent = due === 0 ? 'All caught up' : `${due} due`;
        card.addEventListener('click', () => openDeck(deck.id));
        grid.appendChild(card);
    });
}

document.getElementById('new-deck-btn').addEventListener('click', () => {
    const name = prompt('Deck name');
    if (!name || !name.trim()) return;
    const deck = store.createDeck(name.trim());
    openDeck(deck.id);
});

// --- Single deck view ---

function openDeck(deckId) {
    currentDeckId = deckId;
    showView('deck');
    renderDeckView();
}

function renderDeckView() {
    const deck = store.getDeck(currentDeckId);
    if (!deck) { showView('decks'); return; }

    document.getElementById('deck-title').textContent = deck.name;
    const list = document.getElementById('card-list');
    const cards = store.getCardsForDeck(currentDeckId);
    document.getElementById('cards-empty-hint').hidden = cards.length > 0;
    list.innerHTML = '';

    cards.forEach((card) => {
        const li = document.createElement('li');
        li.className = 'card-row';
        li.innerHTML = `
            <div class="card-row-content">
                <div class="card-field"><span class="label">Front</span><span class="front-text"></span></div>
                <div class="card-field"><span class="label">Back</span><span class="back-text"></span></div>
            </div>
            <span class="due-tag"></span>
            <div class="card-row-actions">
                <button class="icon-btn edit-btn" title="Edit">✏️</button>
                <button class="icon-btn danger delete-btn" title="Delete">🗑️</button>
            </div>
        `;
        li.querySelector('.front-text').textContent = card.front;
        li.querySelector('.back-text').textContent = card.back;
        li.querySelector('.due-tag').textContent = `due ${card.dueDate}`;

        li.querySelector('.edit-btn').addEventListener('click', () => {
            const front = prompt('Front', card.front);
            if (front === null) return;
            const back = prompt('Back', card.back);
            if (back === null) return;
            store.updateCardContent(card.id, front.trim(), back.trim());
            renderDeckView();
        });

        li.querySelector('.delete-btn').addEventListener('click', () => {
            if (!confirm('Delete this card?')) return;
            store.deleteCard(card.id);
            renderDeckView();
        });

        list.appendChild(li);
    });
}

document.getElementById('card-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const front = document.getElementById('card-front-input');
    const back = document.getElementById('card-back-input');
    if (!front.value.trim() || !back.value.trim()) return;
    store.createCard(currentDeckId, front.value.trim(), back.value.trim());
    front.value = '';
    back.value = '';
    renderDeckView();
});

document.getElementById('delete-deck-btn').addEventListener('click', () => {
    const deck = store.getDeck(currentDeckId);
    if (!deck) return;
    if (!confirm(`Delete "${deck.name}" and all its cards?`)) return;
    store.deleteDeck(currentDeckId);
    showView('decks');
});

document.getElementById('study-btn').addEventListener('click', () => startStudy(currentDeckId));

// --- Import / export ---

document.getElementById('export-deck-btn').addEventListener('click', () => {
    const deck = store.getDeck(currentDeckId);
    const cards = store.getCardsForDeck(currentDeckId);
    const payload = { deck, cards };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${deck.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'deck'}.json`;
    a.click();
    URL.revokeObjectURL(url);
});

document.getElementById('import-deck-btn').addEventListener('click', () => {
    document.getElementById('import-file-input').click();
});

document.getElementById('import-file-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;

    try {
        const text = await file.text();
        const payload = JSON.parse(text);
        if (!payload.deck || !Array.isArray(payload.cards)) throw new Error('Not a valid lrn deck export');

        const newDeck = store.createDeck(`${payload.deck.name} (imported)`);
        payload.cards.forEach((c) => {
            const card = store.createCard(newDeck.id, c.front, c.back);
            store.saveCardReview(card.id, {
                interval: c.interval || 0,
                repetition: c.repetition || 0,
                easeFactor: c.easeFactor || 2.5,
                dueDate: c.dueDate || new Date().toISOString().slice(0, 10),
            });
        });
        toast(`Imported "${payload.deck.name}" with ${payload.cards.length} cards`, 'success');
        openDeck(newDeck.id);
    } catch (err) {
        toast(`Import failed: ${err.message}`, 'error');
    }
});

// --- Study session ---

function startStudy(deckId) {
    studyQueue = store.getDueCards(deckId);
    studyIndex = 0;
    studyRevealed = false;
    showView('study');
    renderStudyStep();
}

function renderStudyStep() {
    const gradeRow = document.getElementById('grade-row');
    const complete = document.getElementById('study-complete');
    const flashcard = document.getElementById('flashcard');
    const progress = document.getElementById('study-progress');

    if (studyIndex >= studyQueue.length) {
        flashcard.hidden = true;
        gradeRow.hidden = true;
        complete.hidden = false;
        progress.textContent = '';
        return;
    }

    flashcard.hidden = false;
    complete.hidden = true;
    studyRevealed = false;

    const card = studyQueue[studyIndex];
    progress.textContent = `Card ${studyIndex + 1} of ${studyQueue.length}`;
    document.getElementById('flashcard-front').textContent = card.front;
    document.getElementById('flashcard-back').textContent = card.back;
    document.getElementById('flashcard-back').hidden = true;
    document.getElementById('flashcard-hint').hidden = false;
    gradeRow.hidden = true;
}

document.getElementById('flashcard').addEventListener('click', () => {
    if (studyIndex >= studyQueue.length || studyRevealed) return;
    studyRevealed = true;
    document.getElementById('flashcard-back').hidden = false;
    document.getElementById('flashcard-hint').hidden = true;
    document.getElementById('grade-row').hidden = false;
});

document.querySelectorAll('[data-grade]').forEach((btn) => {
    btn.addEventListener('click', () => {
        if (!studyRevealed) return;
        const card = studyQueue[studyIndex];
        const quality = sm2.GRADES[btn.dataset.grade];
        const next = sm2.schedule(card, quality);
        store.saveCardReview(card.id, next);
        studyIndex += 1;
        renderStudyStep();
    });
});

// --- Account / auth / sync ---

function renderAccountView() {
    const auth = store.getAuth();
    document.getElementById('account-logged-out').hidden = !!auth;
    document.getElementById('account-logged-in').hidden = !auth;
    if (auth) {
        document.getElementById('account-email').textContent = auth.email;
        const lastSync = store.getLastSync();
        document.getElementById('last-sync-text').textContent = lastSync
            ? `Last synced ${new Date(lastSync).toLocaleString()}`
            : 'Not synced yet — click "Sync now" to back up your decks.';
    }
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    try {
        const { token } = await api.login(email, password);
        store.setAuth({ token, email });
        toast('Logged in', 'success');
        await triggerSync();
        renderAccountView();
    } catch (err) {
        toast(err.message, 'error');
    }
});

document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('register-email').value.trim();
    const password = document.getElementById('register-password').value;
    try {
        const { token } = await api.register(email, password);
        store.setAuth({ token, email });
        toast('Account created', 'success');
        await triggerSync();
        renderAccountView();
    } catch (err) {
        toast(err.message, 'error');
    }
});

document.getElementById('logout-btn').addEventListener('click', () => {
    store.setAuth(null);
    renderAccountView();
    toast('Logged out');
});

document.getElementById('sync-now-btn').addEventListener('click', () => triggerSync(true));

async function triggerSync(manual = false) {
    try {
        const result = await runSync();
        if (result.skipped) return;
        renderAccountView();
        if (manual) toast('Sync complete', 'success');
    } catch (err) {
        toast(`Sync failed: ${err.message}`, 'error');
    }
}

// --- Init ---

showView('decks');
if (store.getAuth()) {
    triggerSync();
}
