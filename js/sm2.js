// sm2.js — SuperMemo SM-2 spaced repetition scheduling algorithm.
// Grades map to the classic 0-5 quality scale: Again=0, Hard=3, Good=4, Easy=5.

export const GRADES = {
    again: 0,
    hard: 3,
    good: 4,
    easy: 5,
};

/**
 * Given a card's current SM-2 state and a review quality (0-5), returns the
 * next scheduling state: { interval, repetition, easeFactor, dueDate }.
 */
export function schedule(card, quality) {
    let { interval, repetition, easeFactor } = card;
    easeFactor = easeFactor || 2.5;

    if (quality < 3) {
        repetition = 0;
        interval = 1;
    } else {
        if (repetition === 0) {
            interval = 1;
        } else if (repetition === 1) {
            interval = 6;
        } else {
            interval = Math.round(interval * easeFactor);
        }
        repetition += 1;
    }

    easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + interval);

    return {
        interval,
        repetition,
        easeFactor: Math.round(easeFactor * 100) / 100,
        dueDate: dueDate.toISOString().slice(0, 10),
    };
}
