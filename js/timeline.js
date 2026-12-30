/** Compose the reverse-chronological timeline from the content files.
 *
 *  Nothing here touches the DOM. The timeline is assembled rather than
 *  authored, so adding a role in the admin puts it on the timeline with
 *  no second edit. */

export const KIND_ORDER = { role: 0, education: 1, project: 2, milestone: 3 };

const DATE = /^(\d{4})(-(0[1-9]|1[0-2]))?$/;

/** Interface labels, not content: they format a date, they do not say anything
 *  about Ahmed. Fixed rather than Intl.DateTimeFormat so the badge reads the
 *  same on every machine and the render tests can assert it. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function yearOf(value) {
  const match = DATE.exec(String(value ?? '').trim());
  return match ? Number(match[1]) : null;
}

/** The entry's own stop on the rail, under the year station its group is
 *  headed by. A year alone made the chronology unreadable: four entries sat
 *  under one 2024 badge in December, September, April and March order with
 *  nothing saying so. A year-only source date leaves `month` empty rather than
 *  inventing one; render.js draws no stop for it. */
function badgeOf(value) {
  const match = DATE.exec(String(value ?? '').trim());
  if (!match) return null;
  const month = match[3] ? MONTHS[Number(match[3]) - 1] : '';
  return { month, year: match[1] };
}

/** Each record that is not hidden, with its place in the FILE. The visual editor
 *  writes to that place, so it is taken before anything is dropped or sorted. */
function shown(list) {
  return (list ?? []).map((item, index) => [item, index]).filter(([item]) => item && !item.hidden);
}

function entry(fields) {
  return {
    id: fields.id,
    kind: fields.kind,
    // Finer than `kind`, and only a milestone ever sets it — a certificate, an
    // award, a day of volunteering. render.js's kindLabel() reads this before
    // falling back to `kind` for everyone else.
    milestoneKind: fields.milestoneKind ?? null,
    sortDate: fields.sortDate,
    year: fields.year,
    badge: badgeOf(fields.sortDate),
    order: fields.order ?? null,
    title: fields.title,
    org: fields.org ?? '',
    orgLogo: fields.orgLogo ?? null,
    location: fields.location ?? '',
    dateRange: fields.dateRange ?? '',
    bullets: fields.bullets ?? [],
    images: fields.images ?? [],
    blocks: fields.blocks ?? [],
    workRef: fields.workRef ?? null,
    link: fields.link ?? null,
    outboundLinks: fields.outboundLinks ?? null,
    /** The record's own list of links once it has been edited, null until then;
     *  js/render.js works the starting list out from the fields above. */
    linkItems: fields.linkItems ?? null,
    readMore: fields.readMore ?? null,
    workRefTitle: null,
    /** Which file and record this row was composed from. The admin needs it to
     *  open the right form; the site ignores it. */
    source: fields.source ?? null,
    /** The same record as a place in the data files: `education.items[1]`. */
    address: fields.address ?? null,
    note: fields.note ?? '',
  };
}

function fromExperience(experience) {
  const out = [];
  for (const [company, c] of shown(experience.items)) {
    for (const [role, r] of shown(company.roles)) {
      const year = yearOf(role.startDate);
      if (year === null) continue;
      out.push(entry({
        id: role.id, kind: 'role', sortDate: role.startDate, year, order: role.order,
        title: role.title, org: company.company, orgLogo: company.logo ?? null,
        location: company.location, dateRange: role.displayDate,
        bullets: role.bullets, images: role.images, blocks: role.blocks,
        workRef: role.workRef, linkItems: role.linkItems, readMore: role.readMore,
        address: `experience.items[${c}].roles[${r}]`,
        source: { collection: 'experience', id: role.id },
      }));
    }
  }
  return out;
}

function fromEducation(education) {
  const out = [];
  for (const [item, i] of shown(education.items)) {
    const year = yearOf(item.endDate);
    if (year === null) continue;
    out.push(entry({
      id: item.id, kind: 'education', sortDate: item.endDate, year, order: item.order,
      title: item.degree, org: item.institution, orgLogo: item.logo ?? null,
      location: item.location, dateRange: item.displayDate,
      note: item.grade, images: item.images, blocks: item.blocks,
      linkItems: item.linkItems, address: `education.items[${i}]`,
      source: { collection: 'education', id: item.id },
    }));
  }
  return out;
}

function fromProjects(projects) {
  const out = [];
  for (const [item, i] of shown(projects.items)) {
    if (item.timeline !== true) continue;
    const year = yearOf(item.startDate);
    if (year === null) continue;
    out.push(entry({
      id: item.id, kind: 'project', sortDate: item.startDate, year, order: item.order,
      title: item.title, org: item.org, dateRange: item.displayDate,
      // Not `blocks` and not `images`: those are the Selected Work entry's
      // depth, and duplicating them here is what the spec's no-duplication
      // rule forbids. These are the few lines that give a reader a reason to
      // follow the link at all.
      bullets: item.timelineBullets,
      outboundLinks: item.links,
      workRef: item.id, readMore: item.readMore,
      address: `projects.items[${i}]`,
      source: { collection: 'projects', id: item.id },
    }));
  }
  return out;
}

function fromMilestones(milestones) {
  const out = [];
  for (const [item, i] of shown(milestones.items)) {
    const year = yearOf(item.date);
    if (year === null) continue;
    out.push(entry({
      id: item.id, kind: 'milestone', milestoneKind: item.kind, sortDate: item.date, year, order: item.order,
      title: item.title, org: item.org, note: item.note, images: item.images,
      link: item.link, workRef: item.workRef, linkItems: item.linkItems, readMore: item.readMore,
      address: `milestones.items[${i}]`,
      source: { collection: 'milestones', id: item.id },
    }));
  }
  return out;
}

function compare(a, b) {
  if (a.sortDate !== b.sortDate) return a.sortDate > b.sortDate ? -1 : 1;
  const orderA = Number.isFinite(a.order) ? a.order : Number.MAX_SAFE_INTEGER;
  const orderB = Number.isFinite(b.order) ? b.order : Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) return orderA - orderB;
  return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
}

/** Build year groups, newest first. */
export function buildTimeline({ experience = {}, education = {}, projects = {}, milestones = {}, settings } = {}) {
  const all = [
    ...fromExperience(experience),
    ...fromEducation(education),
    ...fromProjects(projects),
    ...fromMilestones(milestones),
  ].sort(compare);

  // A role's bullets span everything it covered, and its link points at one of
  // those things. "Read more about this work" therefore claimed the whole block
  // was one project. Carrying the target's title lets the link name what it
  // actually opens. A project entry links to itself, so it needs no name.
  //
  // A project that is hidden, deleted, or in a section that is switched off is
  // not on the page, so a link to it would go nowhere.
  const workOff = settings?.sections?.work?.enabled === false;
  const targets = new Map((projects.items ?? []).map((p) => [p.id, p]));
  for (const item of all) {
    if (!item.workRef) continue;
    const target = targets.get(item.workRef);
    if (item.workRef !== item.id) item.workRefTitle = target?.title ?? null;
    if (workOff || !target || target.hidden) item.readMore = { ...item.readMore, hidden: true };
  }

  const groups = new Map();
  for (const item of all) {
    if (!groups.has(item.year)) groups.set(item.year, []);
    groups.get(item.year).push(item);
  }

  return [...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, entries]) => ({ year, entries }));
}

/** "Apr 2026", "2018" for a year-only date, "Present" passed through. */
export function spanLabel(value) {
  const text = String(value ?? '').trim();
  if (/^present$/i.test(text)) return 'Present';
  const match = DATE.exec(text);
  if (!match) return '';
  return match[3] ? `${MONTHS[Number(match[3]) - 1]} ${match[1]}` : match[1];
}

/** The hero's organisation pills: every company and institution ticked "Show
 *  in hero", newest first, with its span read from the same dates the
 *  timeline uses, so the two can never disagree. A company's span runs from
 *  its earliest role to its latest, and is open ("Present") if any role is.
 *  YYYY-MM strings compare correctly as text, which is all the min/max needs.
 *  `address` is the record; `startAddress` is the date the span opens with. */
export function heroOrgs({ experience = {}, education = {} } = {}) {
  const orgs = [];
  for (const [company, c] of shown(experience.items)) {
    if (!company.hero) continue;
    const address = `experience.items[${c}]`;
    const indexed = shown(company.roles);
    const roles = indexed.map(([role]) => role);
    const starts = roles.map((r) => String(r.startDate ?? '')).filter((d) => DATE.test(d)).sort();
    const first = indexed.find(([role]) => String(role.startDate ?? '') === starts[0]);
    const open = roles.some((r) => /^present$/i.test(String(r.endDate ?? '').trim()));
    const ends = roles.map((r) => String(r.endDate ?? '')).filter((d) => DATE.test(d)).sort();
    orgs.push({ address, startAddress: first ? `${address}.roles[${first[1]}].startDate` : address,
      name: company.shortName || company.company, logo: company.logo ?? null,
      start: starts[0] ?? '', end: open ? 'Present' : ends.at(-1) ?? '' });
  }
  for (const [item, i] of shown(education.items)) {
    if (!item.hero) continue;
    orgs.push({ address: `education.items[${i}]`, startAddress: `education.items[${i}].startDate`,
      name: item.shortName || item.institution, logo: item.logo ?? null,
      start: String(item.startDate ?? ''), end: String(item.endDate ?? '') });
  }
  const rank = (o) => (o.end === 'Present' ? '9999' : o.end);
  return orgs
    .sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) > rank(b) ? -1 : 1))
    .map((o) => {
      const from = spanLabel(o.start);
      const to = spanLabel(o.end);
      return { ...o,
        span: from && to ? `${from} – ${to}` : from || to };
    });
}
