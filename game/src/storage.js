// Best-campaign record for Lantern Guard, kept in localStorage so a
// returning player sees the grade and round count to beat on the title
// screen. Storage failures (private mode, file URLs) degrade to no record.

const KEY = 'lantern-guard-best-v1';

export function loadBest() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.grade !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

const GRADE_SCORE = { S: 4, A: 3, B: 2, C: 1 };

export function saveBest(record) {
  try {
    const prev = loadBest();
    if (prev) {
      const better =
        GRADE_SCORE[record.grade] > GRADE_SCORE[prev.grade] ||
        (GRADE_SCORE[record.grade] === GRADE_SCORE[prev.grade] &&
          record.rounds < prev.rounds);
      if (!better) return prev;
    }
    localStorage.setItem(KEY, JSON.stringify(record));
    return record;
  } catch {
    return record;
  }
}
