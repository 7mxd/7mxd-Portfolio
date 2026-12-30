/** "Dates as shown" follows the start and end until it is written by hand.
 *
 *  Nothing in the files says which of the two a text is. It is automatic when it
 *  reads exactly as its own dates would be written, so a text of his own stays
 *  and one that says the same as the dates goes on following them.
 *
 *  Pure: no DOM, no store.
 */
import { spanLabel } from '../js/timeline.js';
import { getIn, setIn } from './address.js';

const DASH = ' — ';
const label = (date, yearsOnly) => spanLabel(yearsOnly ? String(date ?? '').slice(0, 4) : date).replace('Present', 'present');
const isPresent = (date) => /^present$/i.test(String(date ?? '').trim());

/** The words for a record's dates. `kind` is job, education or project. */
export function datesText(kind, { startDate, endDate } = {}, yearsOnly = false) {
  const start = label(startDate, yearsOnly);
  const open = isPresent(endDate) || (kind !== 'education' && !String(endDate ?? '').trim());
  const end = open ? 'present' : label(endDate, yearsOnly);
  if (!start) return open ? '' : end;
  return end && end !== start ? start + DASH + end : start;
}

/** How the text of a record follows its dates: a function from a record to the
 *  new text, or null when the text is his own. */
function rule(kind, record) {
  const text = record.displayDate ?? '';
  for (const yearsOnly of [false, true]) {
    if (text === datesText(kind, record, yearsOnly)) return (next) => datesText(kind, next, yearsOnly);
    // A project keeps no end date, so an end he typed stays as it is.
    const start = label(record.startDate, yearsOnly);
    if (kind === 'project' && start && text.startsWith(start + DASH)) {
      return (next) => label(next.startDate, yearsOnly) + text.slice(start.length);
    }
  }
  return null;
}

export const followsDates = (kind, record) => rule(kind, record) !== null;

const complete = (date) => !String(date ?? '').trim() || spanLabel(date) !== '';

/** The text after a change of dates, or undefined to leave it alone. */
function followed(kind, before, after) {
  const write = rule(kind, before);
  if (!write) return undefined;
  // Half a date, as it is being typed, or none: the last good text stays.
  if (!complete(after.startDate) || !complete(after.endDate)) return before.displayDate ?? '';
  if (kind !== 'education' && !after.startDate) return before.displayDate ?? '';
  return write(after) || (before.displayDate ?? '');
}

/** Every record with shown dates: its kind, file and place in the file. */
function records(data) {
  const plain = (name, kind) => (data[name]?.items ?? []).map((record, i) => ({ kind, name, path: ['items', i], record }));
  return [
    ...(data.experience?.items ?? []).flatMap((company, i) => (company?.roles ?? [])
      .map((record, j) => ({ kind: 'job', name: 'experience', path: ['items', i, 'roles', j], record }))),
    ...plain('education', 'education'), ...plain('projects', 'project'),
  ];
}

const same = (a, b, key) => (a?.[key] ?? '') === (b?.[key] ?? '');

/** `after` with the shown dates brought along. `before` is the data this edit
 *  was made on, and `origin` the data before the step it belongs to: a date is
 *  typed letter by letter, and only the whole date can be read. */
export function followShownDates(before, after, origin = before) {
  let next = after;
  for (const { kind, name, path, record } of records(after)) {
    if (after[name] === before[name]) continue;
    const was = getIn(before[name], path);
    const from = getIn(origin[name], path);
    if (!record || !was || !from || was.id !== record.id || from.id !== record.id) continue;
    if (same(was, record, 'startDate') && same(was, record, 'endDate')) continue;
    if (!same(was, record, 'displayDate')) continue;
    const text = followed(kind, from, record);
    if (text === undefined || text === (record.displayDate ?? '')) continue;
    next = { ...next, [name]: setIn(next[name], [...path, 'displayDate'], text || undefined) };
  }
  return next;
}
