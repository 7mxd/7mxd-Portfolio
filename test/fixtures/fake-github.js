import { createHash } from 'node:crypto';

/** GitHub's Git Data API over one branch, in memory: refs, commits, trees and
 *  blobs. `calls` is what was asked of it; `before[step]` runs just before that
 *  step answers, to move the branch at a bad moment. */
export function fakeGitHub(files = {}) {
  const sha1 = (type, body) => createHash('sha1').update(`${type} ${body.length}\0`).update(body).digest('hex');
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  const calls = [];
  const gh = { calls, before: {}, status: null, truncated: false, refuse: null };

  const addBlob = (bytes) => { const sha = sha1('blob', bytes); blobs.set(sha, bytes); return sha; };
  const addTree = (map) => { const sha = sha1('tree', Buffer.from(JSON.stringify(Object.entries(map).sort()))); trees.set(sha, map); return sha; };
  const addCommit = (c) => { const sha = sha1('commit', Buffer.from(JSON.stringify(c) + commits.size)); commits.set(sha, c); return sha; };
  let head = addCommit({ message: 'start', parents: [],
    tree: addTree(Object.fromEntries(Object.entries(files).map(([p, text]) => [p, addBlob(Buffer.from(text))]))) });

  const live = () => trees.get(commits.get(head).tree);
  gh.shas = () => ({ ...live() });
  gh.text = (path) => blobs.get(live()[path])?.toString('utf8');
  gh.bytes = (path) => blobs.get(live()[path]);
  gh.head = () => ({ sha: head, ...commits.get(head) });
  gh.count = () => { let n = 0; for (let c = head; c; c = commits.get(c).parents[0]) n += 1; return n; };
  /** Somebody else pushes. */
  gh.push = (path, text) => {
    head = addCommit({ message: 'elsewhere', parents: [head], tree: addTree({ ...live(), [path]: addBlob(Buffer.from(text)) }) });
  };

  const answer = (status, body) => ({ ok: status < 300, status, json: async () => body });
  gh.fetch = async (url, { method = 'GET', body, cache } = {}) => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace('/repos/7mxd/7mxd-Portfolio/', '');
    const step = `${method} ${path.replace(/[0-9a-f]{40}/, ':sha')}`;
    const sent = body ? JSON.parse(body) : null;
    calls.push({ step, url, body: sent, cache });
    gh.before[step]?.();
    if (gh.status) return answer(gh.status, { message: 'Bad credentials' });
    if (step === 'GET git/ref/heads/main') return answer(200, { object: { sha: head } });
    if (step === 'GET git/commits/:sha') return answer(200, { tree: { sha: commits.get(path.split('/')[2]).tree } });
    if (step === 'GET git/trees/:sha') {
      const map = trees.get(path.split('/')[2]);
      const all = Object.entries(map).map(([p, sha]) => ({ path: p, sha, type: 'blob', mode: '100644' }));
      return answer(200, { truncated: gh.truncated, tree: gh.truncated ? all.slice(0, 1) : all });
    }
    if (method === 'GET' && path.startsWith('contents/')) {
      const at = searchParams.get('ref');
      const map = at ? trees.get(commits.get(at).tree) : live();
      const sha = map[decodeURIComponent(path.slice('contents/'.length))];
      return sha ? answer(200, { sha, content: blobs.get(sha).toString('base64') }) : answer(404, {});
    }
    if (step === 'POST git/blobs') return answer(201, { sha: addBlob(Buffer.from(sent.content, sent.encoding === 'base64' ? 'base64' : 'utf8')) });
    if (step === 'POST git/trees') {
      return answer(201, { sha: addTree({ ...trees.get(sent.base_tree), ...Object.fromEntries(sent.tree.map((t) => [t.path, t.sha])) }) });
    }
    if (step === 'POST git/commits') return answer(201, { sha: addCommit({ message: sent.message, tree: sent.tree, parents: sent.parents }) });
    if (step === 'PATCH git/refs/heads/main') {
      if (gh.refuse) return answer(422, { message: gh.refuse });
      if (sent.force !== false) return answer(500, { message: 'forced' });
      if (commits.get(sent.sha).parents[0] !== head) return answer(422, { message: 'Update is not a fast forward' });
      head = sent.sha;
      return answer(200, { object: { sha: head } });
    }
    return answer(404, { message: `No such call: ${step}` });
  };
  return gh;
}
