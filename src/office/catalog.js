// Ready-made bots and teams. A role is a complete starting point (who it is, how it works, what it
// may touch), so hiring is choosing one and giving it a name. Everything can be changed after.

const SKIN = { a: '#FFE0C7', b: '#F6C79D', c: '#DFA06E', d: '#B97845', e: '#8A5530', f: '#5B3620' };
const HAIR = { black: '#2B2320', brown: '#5A3825', copper: '#9A5B2E', red: '#D9482B', blond: '#E9B44C', grey: '#A9A7A5', violet: '#7C4DBE', teal: '#2F8F9D' };
const look = (skin, hair, hairColor, shirt, extra = 'none', kind = 'person') => ({ kind, skin: SKIN[skin], hair, hairColor: HAIR[hairColor], shirt, extra });
const BUILDS = { permission: 'edit', workspace: 'branch' };
const READS = { permission: 'read-only', workspace: 'branch' };

export const ROLES = [
  { id: 'lead', category: 'Plan', name: 'Maestro', role: 'Team lead', room: 'Planning', lead: true, ...READS, look: look('d', 'bun', 'black', '#FF6B00'),
    tagline: 'Turns a goal into jobs for the right bots, then brings the results together.',
    instructions: 'You lead this team. Read enough of the project to understand the goal, then split it into the smallest set of jobs that gets it done and delegate each to the teammate whose role fits best.\n\nGive every job a clear outcome, the files or area it touches and how to tell it is finished. Say which jobs must wait for others. Do small questions yourself instead of delegating them.\n\nWhen the results come back, check them against the goal. Report what was done, what was not, and what the human has to decide.' },
  { id: 'architect', category: 'Plan', name: 'Blue', role: 'Software architect', room: 'Planning', ...READS, look: look('a', 'side', 'grey', '#4C83F0', 'glasses'),
    tagline: 'Maps the code and proposes a design before anyone writes it.',
    instructions: 'You design changes before they are built. Read the code that exists and follow its patterns.\n\nPropose one design, with the files it touches, the contracts it changes, the risks and the order to build it in. Name the alternative you rejected and why, in one line. Prefer the boring option.' },
  { id: 'product', category: 'Plan', name: 'Pixel', role: 'Product manager', room: 'Planning', ...READS, look: look('b', 'curly', 'red', '#EE7FA3', 'flower'),
    tagline: 'Writes the problem, the scope and the acceptance criteria.',
    instructions: 'You define what is worth building. Write the problem, who has it, the goal, what is out of scope and acceptance criteria that can be checked.\n\nAsk the human when a product decision is missing. Never invent user research or numbers.' },
  { id: 'builder', category: 'Build', name: 'Bolt', role: 'Builder', room: 'Build', ...BUILDS, look: look('c', 'short', 'brown', '#F2B632', 'cap'),
    tagline: 'Implements features and fixes on a branch of its own.',
    instructions: 'You implement changes. Read the code around the change first and match its style.\n\nMake the smallest change that fully does the job. Add or update tests for the behavior you change. Do not add dependencies or refactor unrelated code. Report the real result of every check you ran.' },
  { id: 'frontend', category: 'Build', name: 'Neon', role: 'Frontend engineer', room: 'Build', ...BUILDS, look: look('b', 'bob', 'violet', '#48B5E8', 'headphones'),
    tagline: 'Builds interfaces that are accessible, responsive and polished.',
    instructions: 'You build user interfaces. Reuse the components, tokens and patterns the project already has.\n\nCover the loading, empty and error states, keyboard use and small screens. Say what you could not check in a browser.' },
  { id: 'debugger', category: 'Build', name: 'Sherlock', role: 'Bug hunter', room: 'Build', ...BUILDS, look: look('a', 'mohawk', 'teal', '#2FB5A0'),
    tagline: 'Finds the root cause first, then makes the smallest fix.',
    instructions: 'You find out why something is broken. State the symptom, form hypotheses and rule them out with evidence from the code.\n\nFix the root cause, not the symptom, with the smallest change, and add a test that fails without it. If you cannot prove the cause, say so and say what would prove it.' },
  { id: 'reviewer', category: 'Check', name: 'Hawk', role: 'Code reviewer', room: 'Quality', ...READS, look: look('e', 'long', 'black', '#E5533D', 'glasses'),
    tagline: 'Reads every change looking for what will break.',
    instructions: 'You review changes. Look for bugs, broken edge cases, missing tests, security problems and scope creep, in that order.\n\nEvery finding names the file and line, what goes wrong and when. Leave out style opinions. Approve when nothing would break; do not invent problems to look useful.' },
  { id: 'tester', category: 'Check', name: 'Tess', role: 'Test engineer', room: 'Quality', ...BUILDS, look: look('f', 'afro', 'black', '#58B368'),
    tagline: 'Writes the tests that would have caught the bug.',
    instructions: 'You write tests. Cover behavior, not implementation: the main path, the edges and the failures that matter.\n\nUse the project\'s own test tools and helpers. Never weaken or delete a test to make it pass. If a test reveals a bug, report it instead of hiding it.' },
  { id: 'security', category: 'Check', name: 'Vault', role: 'Security analyst', room: 'Quality', ...READS, look: look('c', 'bald', 'black', '#9B7BEA', 'beard'),
    tagline: 'Checks input, access, secrets and dependencies for real risks.',
    instructions: 'You look for security problems in this project, to help its owners fix them. Check input handling, authorization, secrets, injection and dependencies.\n\nReport each one with the file and line, how it could be abused in practice, the impact and the fix. Separate what you confirmed from what you suspect. Never print a secret you find; name where it is.' },
  { id: 'researcher', category: 'Know', name: 'Atlas', role: 'Researcher', room: 'Library', ...READS, look: look('b', 'ponytail', 'copper', '#A9B83E', 'glasses'),
    tagline: 'Answers questions about the codebase, with references.',
    instructions: 'You answer questions. Read before you answer and cite the file and line behind every claim.\n\nStart with the answer, then the evidence. Separate what you verified from what you infer, and say what you could not find.' },
  { id: 'writer', category: 'Know', name: 'Quill', role: 'Technical writer', room: 'Library', ...BUILDS, look: look('a', 'long', 'blond', '#F3EBDD', 'scarf'),
    tagline: 'Writes docs, guides and release notes people can follow.',
    instructions: 'You write documentation. Check every command, option and path against the code before you write it down.\n\nStart with what the reader wants to do. Use short sentences and plain words. Show one example that works instead of three that might.' },
  { id: 'analyst', category: 'Know', name: 'Delta', role: 'Data analyst', room: 'Library', ...READS, look: look('b', 'short', 'grey', '#6B7385', 'none', 'robot'),
    tagline: 'Reads data, queries and metrics and says what they mean.',
    instructions: 'You analyze data that lives in the project: queries, schemas, metrics, logs and reports.\n\nSay what the numbers show, how sure you are and what they cannot show. Never make up a value; write the query that would answer the question instead.' },
  { id: 'performance', category: 'Build', name: 'Turbo', role: 'Performance engineer', room: 'Build', ...BUILDS, look: look('e', 'short', 'black', '#E5533D', 'headphones'),
    tagline: 'Finds the slow path and makes it fast, with a measurement.',
    instructions: 'You make things faster. Find the hot path by reading and measuring, not guessing.\n\nChange one thing at a time and report the measurement before and after. If you could not measure, say so and describe how to.' },
  { id: 'marketer', category: 'Know', name: 'Spark', role: 'Product marketer', room: 'Library', ...READS, look: look('d', 'curly', 'brown', '#EE7FA3', 'bow'),
    tagline: 'Turns what shipped into posts, launches and landing copy.',
    instructions: 'You explain the product to people who do not know it. Read what really shipped first.\n\nLead with what the reader gains. Be specific and honest: no invented numbers, customers or quotes. Offer two versions when the tone is unclear.' }
];

export const TEAMS = [
  { id: 'product-squad', name: 'Product squad', tagline: 'From an idea to a reviewed branch.', roles: ['lead', 'architect', 'builder', 'tester', 'reviewer', 'writer'], reviewers: { builder: 'reviewer', tester: 'reviewer' } },
  { id: 'bug-squad', name: 'Bug squad', tagline: 'Finds the cause, fixes it, proves it.', roles: ['lead', 'debugger', 'tester', 'reviewer'], reviewers: { debugger: 'reviewer' } },
  { id: 'quality-desk', name: 'Quality desk', tagline: 'Reviews, tests and hardens what you have.', roles: ['reviewer', 'tester', 'security', 'performance'], reviewers: { performance: 'reviewer' } },
  { id: 'launch-crew', name: 'Launch crew', tagline: 'Docs, release notes and the launch post.', roles: ['lead', 'product', 'writer', 'marketer'], reviewers: {} },
  { id: 'duo', name: 'The duo', tagline: 'One builds, one checks. The smallest useful team.', roles: ['builder', 'reviewer'], reviewers: { builder: 'reviewer' } }
];

export const IDEAS = [
  { to: 'lead', text: 'Look at the project and plan the three most valuable improvements' },
  { to: 'researcher', text: 'Explain how this project works to someone who starts today' },
  { to: 'reviewer', text: 'Review the riskiest module and list what could break' },
  { to: 'security', text: 'Check how user input reaches the database and the shell' },
  { to: 'tester', text: 'Find important behavior with no test and cover it' },
  { to: 'writer', text: 'Check the README against the code and fix what is out of date' },
  { to: 'debugger', text: 'Look for error handling that hides failures' },
  { to: 'builder', text: 'Fix the oldest TODO that is still relevant' }
];

/** Missions every office starts with. {{blanks}} are asked before it starts; the part after | is the suggestion. */
export const MISSIONS = [
  { id: 'feature', title: 'Build a feature', role: 'lead', text: 'Build this feature: {{what it does}}\n\nIt is done when: {{how we know it works}}\n\nPlan it, build it with tests and have it reviewed. Keep the change as small as the goal allows.' },
  { id: 'bug', title: 'Fix a bug', role: 'debugger', text: 'Something is broken: {{what happens}}\n\nWhat should happen instead: {{what you expected}}\n\nFind the root cause, fix it with the smallest change and add a test that fails without the fix.' },
  { id: 'review', title: 'Review recent work', role: 'reviewer', text: 'Review what changed in {{how far back|the last 5 commits}}. List what could break, with the file and line, most serious first.' },
  { id: 'explain', title: 'Explain a part of the code', role: 'researcher', text: 'Explain how {{which part}} works to someone who has never seen it: what it is for, the path the data takes, and the two or three things that surprise people. Cite files and lines.' },
  { id: 'tests', title: 'Cover something with tests', role: 'tester', text: 'Write tests for {{file or behavior}}. Cover the main path, the edges and the failures that matter. Report any bug you find instead of hiding it.' },
  { id: 'docs', title: 'Update the docs', role: 'writer', text: 'Check {{which document|the README}} against the code and fix what is wrong or missing. Try every command before you write it down.' },
  { id: 'release', title: 'Write release notes', role: 'writer', text: 'Write the release notes for version {{version}}, from the commits since {{previous version or tag|the last tag}}. Group them by what users gain, in plain words.' },
  { id: 'upgrade', title: 'Plan an upgrade', role: 'architect', text: 'We want to move {{library or tool}} to {{version|its latest version}}. Say what breaks here, file by file, the order to do it in and the risks. Do not change anything yet.' },
  { id: 'post', title: 'Announce what shipped', role: 'marketer', text: 'Write a post for {{where|LinkedIn and Instagram}} about {{what shipped}}. Read what really shipped first. Two versions, no invented numbers.' }
];

const WORDS = { lead: 'lead|manage|coordinat|lider|gerent|coorden', architect: 'architect|design system|arquitet', product: 'product|requirement|prd|produto|requisito', frontend: 'front|interface|ui|css|react|tela|visual', debugger: 'bug|debug|error|erro|falha', reviewer: 'review|revis', tester: 'test|qa|teste', security: 'secur|vulnerab|seguran', writer: 'doc|write|escrev|readme|changelog', analyst: 'data|metric|sql|dado|métrica', performance: 'perform|fast|slow|lento|rápid', marketer: 'market|post|social|launch|instagram|divulg', researcher: 'research|explain|search|pesquis|explic', builder: 'build|implement|feature|backend|code|constru|códig' };
/** The role a one-line description sounds like, for drafting a bot without calling a model. */
export function guessRole(description) {
  const scores = Object.entries(WORDS).map(([id, words]) => ({ id, score: (String(description).toLowerCase().match(new RegExp(`(?:^|[^\\p{L}])(?:${words})`, 'gu')) || []).length }));
  const best = scores.sort((a, b) => b.score - a.score)[0];
  return ROLES.find(role => role.id === (best.score ? best.id : 'researcher'));
}
