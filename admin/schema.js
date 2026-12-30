/** Form schema for the admin UI.
 *
 *  This file is load-bearing in a way that is easy to miss: admin/forms-model.js
 *  rebuilds each JSON file from these declarations ALONE. A field the site reads
 *  but this schema does not declare is silently deleted the first time an editor
 *  presses Save. So the rule is:
 *
 *    declare every field that appears in data/*.json or that js/ reads,
 *    and nothing else.
 *
 *  test/admin-roundtrip.test.js is the guard. It loads every real data file,
 *  runs it through buildFormModel then modelToData, and requires the result to
 *  deep-equal the input. If you add a field to a data file, add it here too or
 *  that test will fail.
 *
 *  Field order mirrors the order of keys in the data files, so a save with no
 *  edits produces a minimal diff rather than a wholesale reshuffle.
 *
 *  Flags on a field:
 *    keepEmpty  An empty string or list is saved, and means "show nothing".
 *               A missing value means today's words, so the two must differ.
 *    omitFalse  Saved only when true. `hidden` is the case: shown is no key.
 *    optional   On an object: its required fields count only once it has any.
 *    url        The value is an address, checked by admin/validate.js.
 *    maxAdvised Longer than this is a warning, not an error.
 *    replacedBy The list the page reads instead, once that list is saved. The
 *               old value is kept in the file.
 */

/** src/alt/width/height are required together: a half-filled image is worse
 *  than no image, since js/data.js's normalizeImage throws on a missing src or
 *  alt and a missing width ships `width="0"`, which reintroduces layout shift.
 *  `widthSmall` is the small derivative's REAL width — tools/process_photos.py
 *  caps the long edge, so a portrait derivative is much narrower than the 800
 *  or 1600 in its filename, and js/blocks.js needs the true number for its
 *  srcset `w` descriptors. */
const imageFields = [
  { name:'src', label:'Photograph (large)', type:'image', required:true },
  { name:'srcSmall', label:'Photograph (small)', type:'image' },
  { name:'alt', label:'Alt text', type:'string', required:true },
  { name:'caption', label:'Caption', type:'string' },
  { name:'width', label:'Large width, px', type:'number', required:true },
  { name:'height', label:'Large height, px', type:'number', required:true },
  { name:'widthSmall', label:'Small width, px', type:'number' },
];

const imagesField = { name:'images', label:'Photographs', type:'list', fields: imageFields };
const tagsField = { name:'tags', label:'Tags', type:'list', itemField:{ name:'tag', label:'Tag', type:'string' } };
const bulletsField = { name:'bullets', label:'Bullets', type:'list', itemField:{ name:'bullet', label:'Bullet', type:'text' } };
// js/timeline.js breaks same-date ties on this before falling back to kind
// precedence, so it is a number, not a string: Number.isFinite() decides.
const orderField = { name:'order', label:'Timeline tie-break order', type:'number' };
const hiddenField = { name:'hidden', label:'Hidden', type:'boolean', omitFalse:true };
// Missing is Automatic, `none` is no icon, a name is a built-in one, and a path
// under assets/icons/ is an upload.
const iconField = { name:'icon', label:'Icon (empty for automatic, none for no icon)', type:'icon', accept:'icon' };
const linkFields = [
  { name:'label', label:'Label', type:'string', keepEmpty:true },
  { name:'url', label:'Address', type:'string', url:true },
  iconField,
];
const linkItemsField = { name:'linkItems', label:'Links', type:'list', keepEmpty:true, fields:[...linkFields, hiddenField] };
const readMoreField = { name:'readMore', label:'"Read more" link', type:'object', fields:[
  { name:'label', label:'Label', type:'string', keepEmpty:true }, iconField, hiddenField ] };
const logoField = { name:'logo', label:'Logo', type:'object', fields:[
  { name:'default', label:'Default', type:'image' },
  { name:'light', label:'Light theme', type:'image' },
  { name:'dark', label:'Dark theme', type:'image' } ] };

const sectionFields = [
  { name:'enabled', label:'Enabled', type:'boolean' },
  { name:'heading', label:'Heading', type:'string', keepEmpty:true },
];

// The page's fixed words. js/render.js holds the defaults (DEFAULT_LABELS).
const labelFields = [
  ['skipLink', 'Skip link'],
  ['menuButton', 'Menu button'],
  ['themeSwitch', 'Theme switch'],
  ['bannerClose', 'Close button on the banner'],
  ['coinHint', 'Hint under the portrait'],
  ['coinFlip', 'Button that turns the portrait'],
  ['downloadCv', 'CV button'],
  ['cvUpdated', 'Word before the CV date'],
  ['skillsLegend', 'Note under Skills'],
  ['readMore', '"Read more"'],
  ['kindRole', 'Timeline label: experience'],
  ['kindEducation', 'Timeline label: education'],
  ['kindProject', 'Timeline label: project'],
  ['kindCertification', 'Timeline label: certificate'],
  ['kindAward', 'Timeline label: award'],
  ['kindVolunteering', 'Timeline label: volunteering'],
  ['thesis', 'Thesis label'],
  ['method', 'Method label'],
].map(([name, label]) => ({ name, label, type:'string', keepEmpty:true }));

export const COLLECTIONS = [
  { name:'profile', file:'data/profile.json', label:'Profile', kind:'single', fields:[
    { name:'name', label:'Full name', type:'string', required:true },
    { name:'nameArabic', label:'Arabic name', type:'string' },
    { name:'role', label:'Role line', type:'string' },
    { name:'tagline', label:'Tagline', type:'text' },
    // The hero's pill rows. Organisations are not listed here: they come from
    // the Education and Experience entries ticked "Show in hero", with dates
    // from their own start/end, so the hero and the timeline cannot disagree.
    // `lang` is optional and only meaningful as 'ar' (Arabic face, RTL).
    // `caption` is optional: a short lead-in set into the pill's top border,
    // read before the label ("Bachelor of Science in" + the field).
    { name:'fields', label:'Field pills', type:'list', fields:[
      { name:'label', label:'Label', type:'string', required:true },
      { name:'caption', label:'Caption above (optional)', type:'string' },
      { name:'lang', label:'Language (ar for Arabic)', type:'string' } ] },
    { name:'tools', label:'Tool pills', type:'list', itemField:{ name:'tool', label:'Tool', type:'string' } },
    { name:'status', label:'Availability line', type:'text' },
    { name:'nowBuilding', label:'Now building banner', type:'object', fields:[
      { name:'enabled', label:'Enabled', type:'boolean' },
      { name:'leadIn', label:'Words before the name', type:'string', keepEmpty:true },
      { name:'title', label:'Project name', type:'string' },
      { name:'text', label:'Text after the name', type:'text' },
      { name:'textShort', label:'Shorter text for phones (optional)', type:'text' },
      { name:'linkLabel', label:'Link label', type:'string', keepEmpty:true },
      iconField,
      { name:'url', label:'Link', type:'string', url:true },
      { name:'linkHidden', label:'Hide the link', type:'boolean', omitFalse:true } ] },
    { name:'location', label:'Location', type:'string' },
    { name:'portrait', label:'Hero portrait', type:'object', fields: [...imageFields, hiddenField] },
    { name:'photoBack', label:'Back of the portrait coin', type:'object', optional:true, fields: [...imageFields, hiddenField] },
    // The hero's and Contact's links, in one list. Until it is saved the page
    // works the same links out from `contact`.
    { name:'links', label:'Links', type:'list', keepEmpty:true, fields:[
      { name:'label', label:'Label (left column in Contact)', type:'string', keepEmpty:true },
      { name:'text', label:'Text (right column in Contact)', type:'string', keepEmpty:true },
      { name:'heroText', label:'Text in the header (if not the label)', type:'string', keepEmpty:true },
      { name:'url', label:'Address', type:'string', url:true },
      iconField,
      hiddenField ] },
    { name:'contact', label:'Contact', type:'object', fields:[
      { name:'email', label:'Email', type:'string', replacedBy:'links' },
      { name:'linkedin', label:'LinkedIn', type:'object', replacedBy:'links', fields:[
        { name:'url', label:'URL', type:'string', url:true }, { name:'label', label:'Label', type:'string' } ] },
      { name:'github', label:'GitHub', type:'object', replacedBy:'links', fields:[
        { name:'url', label:'URL', type:'string', url:true }, { name:'label', label:'Label', type:'string' } ] } ] } ] },

  { name:'summary', file:'data/summary.json', label:'Summary', kind:'single', fields:[
    { name:'content', label:'Summary text', type:'text', required:true } ] },

  // `meta` is not read by any module, but it is not dead: test/index-html.test.js
  // pins index.html's description, title, and canonical URL tags to it, which
  // makes it the single source of truth for them. Dropping it here would delete
  // it from the file on the next save and break that pin.
  { name:'settings', file:'data/settings.json', label:'Settings', kind:'single', fields:[
    { name:'cv', label:'CV', type:'object', fields:[
      { name:'path', label:'CV file', type:'image', accept:'.pdf', required:true },
      { name:'downloadName', label:'Download filename', type:'string' },
      iconField,
      hiddenField,
      { name:'updatedHidden', label:'Hide the "Updated" date', type:'boolean', omitFalse:true } ] },
    { name:'siteTitle', label:'Site title', type:'string', required:true },
    { name:'meta', label:'SEO meta', type:'object', fields:[
      { name:'title', label:'Meta title', type:'string' },
      { name:'description', label:'Meta description', type:'text', maxAdvised:165 },
      { name:'url', label:'Site URL', type:'string', url:true },
      // Set once the description is written by hand. Until then it follows the
      // role and the tagline, and test/index-html.test.js holds it to them.
      { name:'descriptionOwn', label:'Description written by hand', type:'boolean', omitFalse:true } ] },
    { name:'topBar', label:'Top bar', type:'object', fields:[
      hiddenField,
      { name:'name', label:'Name beside the logo', type:'string', keepEmpty:true },
      { name:'logo', label:'Logo', type:'image', keepEmpty:true } ] },
    // The site refuses settings without this list, so an emptied menu stays as [].
    { name:'nav', label:'Navigation', type:'list', keepEmpty:true, fields:[
      { name:'id', label:'Section id', type:'string', required:true },
      { name:'label', label:'Label', type:'string', required:true },
      hiddenField ] },
    { name:'sectionOrder', label:'Section order', type:'list', itemField:{ name:'section', label:'Section id', type:'string' } },
    { name:'sections', label:'Section visibility', type:'object', fields:[
      { name:'about', label:'About', type:'object', fields: sectionFields },
      { name:'path', label:'The path so far', type:'object', fields: sectionFields },
      { name:'numbers', label:'By the numbers', type:'object', fields: sectionFields },
      { name:'work', label:'Selected work', type:'object', fields: sectionFields },
      { name:'skills', label:'Skills', type:'object', fields: sectionFields },
      { name:'contact', label:'Contact', type:'object', fields: sectionFields } ] },
    { name:'labels', label:'Fixed words', type:'object', fields: labelFields } ] },

  { name:'education', file:'data/education.json', label:'Education', kind:'list', listKey:'items', itemFields:[
    { name:'id', label:'Id (anchor and timeline key)', type:'string', required:true },
    { name:'institution', label:'Institution', type:'string', required:true },
    { name:'shortName', label:'Short name (hero pill)', type:'string' },
    { name:'hero', label:'Show in hero', type:'boolean' },
    { name:'degree', label:'Degree', type:'string' },
    { name:'location', label:'Location', type:'string' },
    logoField,
    { name:'startDate', label:'Start (YYYY-MM)', type:'string' },
    { name:'endDate', label:'End (YYYY-MM)', type:'string', places:true },
    { name:'displayDate', label:'Display date', type:'string' },
    { name:'grade', label:'Grade', type:'string' },
    orderField,
    imagesField,
    { name:'blocks', label:'Blocks', type:'blocks', scope:'education' },
    linkItemsField,
    hiddenField ] },

  { name:'experience', file:'data/experience.json', label:'Experience', kind:'list', listKey:'items', itemFields:[
    { name:'company', label:'Company', type:'string', required:true },
    { name:'shortName', label:'Short name (hero pill)', type:'string' },
    { name:'hero', label:'Show in hero', type:'boolean' },
    { name:'location', label:'Location', type:'string' },
    logoField,
    { name:'roles', label:'Roles', type:'list', fields:[
      { name:'id', label:'Id (timeline key)', type:'string', required:true },
      { name:'title', label:'Title', type:'string', required:true },
      { name:'startDate', label:'Start (YYYY-MM)', type:'string', places:true },
      { name:'endDate', label:'End (YYYY-MM or Present)', type:'string' },
      { name:'displayDate', label:'Display date', type:'string' },
      orderField,
      { name:'workRef', label:'Selected Work id to link to', type:'string' },
      bulletsField,
      imagesField,
      { name:'blocks', label:'Blocks', type:'blocks', scope:'experience' },
      linkItemsField,
      readMoreField,
      hiddenField ] },
    hiddenField ] },

  { name:'projects', file:'data/projects.json', label:'Projects', kind:'list', listKey:'items', itemFields:[
    { name:'id', label:'Id (anchor)', type:'string', required:true },
    { name:'title', label:'Title', type:'string', required:true },
    { name:'org', label:'Organisation', type:'string' },
    { name:'timeline', label:'Show on the timeline', type:'boolean' },
    { name:'startDate', label:'Start (YYYY-MM)', type:'string', places:'timeline' },
    { name:'displayDate', label:'Display date', type:'string' },
    // Shown under the project's timeline entry, above the link into Selected
    // Work. Separate from `blocks`, which is the deep dive: a timeline entry
    // that says only "read more" gives nobody a reason to.
    { name:'timelineBullets', label:'Timeline bullets', type:'list',
      itemField:{ name:'bullet', label:'Bullet', type:'text' } },
    orderField,
    tagsField,
    { name:'links', label:'Links', type:'object', fields:[
      // One list for Selected Work and the timeline. Until it is saved the page
      // works the same links out from the fields below it.
      { name:'items', label:'Links', type:'list', keepEmpty:true, fields:[
        ...linkFields, hiddenField,
        { name:'workOnly', label:'Only in Selected Work, not on the timeline', type:'boolean', omitFalse:true } ] },
      { name:'ios', label:'App Store URL', type:'string', url:true, replacedBy:'links' },
      { name:'webapp', label:'Web app URL', type:'string', url:true, replacedBy:'links' },
      { name:'github', label:'GitHub URL', type:'string', url:true, replacedBy:'links' },
      { name:'extra', label:'Extra links', type:'list', replacedBy:'links', fields:[
        { name:'url', label:'URL', type:'string', url:true }, { name:'label', label:'Label', type:'string' } ] },
      // One pill per app on the page, with a mark for each store it is on.
      { name:'apps', label:'Apps', type:'list', fields:[
        { name:'label', label:'App name', type:'string' },
        { name:'ios', label:'App Store URL', type:'string', url:true, replacedBy:'links' },
        { name:'android', label:'Google Play URL', type:'string', url:true, replacedBy:'links' },
        { name:'links', label:'Links', type:'list', keepEmpty:true, fields: linkFields } ] } ] },
    imagesField,
    { name:'blocks', label:'Blocks', type:'blocks', scope:'project' },
    readMoreField,
    hiddenField ] },

  { name:'skills', file:'data/skills.json', label:'Skills', kind:'list', listKey:'categories', itemFields:[
    { name:'name', label:'Category name', type:'string', required:true },
    { name:'type', label:'Display type', type:'select', options:[
      {label:'Tags', value:'tags'}, {label:'Simple list', value:'list'}, {label:'Languages', value:'languages'} ] },
    { name:'items', label:'Items', type:'list', fields:[
      { name:'name', label:'Name', type:'string', required:true },
      { name:'level', label:'Level (languages only)', type:'string' },
      // Set on the handful he reaches for most. Thirty-three items set
      // identically is a keyword dump with nowhere for the eye to land; this
      // is the section's only hierarchy, so keep it to a few. Emphasised items
      // must lead their category — test/render.test.js enforces it.
      { name:'primary', label:'Emphasise in the list', type:'boolean' } ] },
    hiddenField ] },

  { name:'milestones', file:'data/milestones.json', label:'Milestones', kind:'list', listKey:'items', itemFields:[
    { name:'id', label:'Id (timeline key)', type:'string', required:true },
    { name:'kind', label:'Kind', type:'select', options:[
      {label:'Certification', value:'certification'},
      {label:'Award', value:'award'},
      {label:'Volunteering', value:'volunteering'} ] },
    { name:'date', label:'Date (YYYY-MM)', type:'string', required:true, places:true },
    { name:'title', label:'Title', type:'string', required:true },
    { name:'org', label:'Organisation', type:'string' },
    { name:'note', label:'Note', type:'text' },
    orderField,
    { name:'link', label:'Verification link', type:'object', replacedBy:'links', fields:[
      { name:'url', label:'URL', type:'string', url:true },
      { name:'label', label:'Label', type:'string' } ] },
    imagesField,
    linkItemsField,
    readMoreField,
    hiddenField ] },

  { name:'metrics', file:'data/metrics.json', label:'Numbers', kind:'list', listKey:'items', itemFields:[
    { name:'value', label:'Value', type:'string', required:true },
    { name:'label', label:'What it counts', type:'string', required:true },
    hiddenField ] }
];

/** Content files the admin does not manage because they are schema, not content.
 *  blocks-registry defines the types available inside blocks fields; it is
 *  edited by hand when new block templates are needed. Named here so
 *  test/admin-roundtrip.test.js can tell "deliberately unmanaged" from
 *  "someone forgot a collection". */
export const UNMANAGED_DATA_FILES = ['blocks-registry.json'];

export function getCollection(name) { return COLLECTIONS.find(c => c.name === name); }

/** What "add an entry" offers, and where each one lands. The admin is organised
 *  around the timeline rather than the files, so this is the only place that
 *  knows a certificate lives in milestones.json and a job is a role nested
 *  inside a company. */
export const TIMELINE_KINDS = [
  { key:'job', label:'Experience', collection:'experience', defaults:{} },
  { key:'education', label:'Education', collection:'education', defaults:{} },
  { key:'project', label:'Project', collection:'projects', defaults:{ timeline:true } },
  { key:'certification', label:'Certificate', collection:'milestones', defaults:{ kind:'certification' } },
  { key:'award', label:'Award', collection:'milestones', defaults:{ kind:'award' } },
  { key:'volunteering', label:'Volunteering', collection:'milestones', defaults:{ kind:'volunteering' } },
];
