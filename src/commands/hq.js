import { execFileSync } from 'node:child_process';
import { brand, output } from '../core/util.js';
import { ROLES, TEAMS } from '../office/catalog.js';
import { createOffice } from '../office/engine.js';

// `maverick hq`: the headquarters where AI bots work in parallel. It is an app of its own, with its
// own process and page; the other actions manage it and its team from the terminal.

const access = bot => (bot.permission === 'read-only' ? 'reads only' : `${bot.permission === 'full' ? 'full access' : 'edits'} ${bot.workspace === 'branch' ? 'on a branch' : 'in the project'}`);

async function withOffice(cwd, work) {
  // Nothing starts from here: these actions manage the team, the HQ runs it.
  const office = await createOffice({ cwd, idle: true });
  try { return await work(office); } finally { office.close(); }
}

function show(address, options) {
  if (options.noOpen || options.json) return;
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  try { execFileSync(opener, process.platform === 'win32' ? ['/c', 'start', address] : [address], { stdio: 'ignore' }); } catch { /* the address is printed */ }
}
async function serve(cwd, port) {
  const { startHq } = await import('../lens/hq.js'), hq = await startHq({ cwd, port });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => hq.stop());
  return hq;
}
/** In the foreground until Ctrl+C. When this project's HQ already runs, its page is opened instead. */
async function openApp(cwd, port, options) {
  const { hqStatus } = await import('../lens/hq.js'), now = await hqStatus(cwd);
  const address = now.running ? now.url : (await serve(cwd, port)).address;
  output(options.json ? JSON.stringify({ address, running: now.running }) : `${brand()} / HQ\n\n${now.running ? '✓ already running in the background' : '✓ the office is open'}\n\nOpen:\n${address}\n\n${now.running ? 'Stop it with: maverick hq stop' : 'Ctrl+C closes it. To keep bots working with this terminal closed: maverick hq start'}`);
  show(address, options);
}

async function hqCommand(cwd, [action = 'open', target], options) {
  const port = options.port === undefined ? undefined : Number(options.port);
  if (action === 'open') return openApp(cwd, port, options);
  if (action === 'serve') return serve(cwd, port, options);
  if (action === 'start') { const { openHq } = await import('../lens/hq.js'), hq = await openHq(cwd, { port }); show(hq.url, options); return output(options.json ? JSON.stringify(hq) : `${brand()} / HQ
✓ ${hq.started ? 'running in the background' : 'already running'} at ${hq.url}
Bots and routines go on with the browser closed. Stop it with: maverick hq stop`); }
  if (action === 'stop') { const { stopHq } = await import('../lens/hq.js'), result = await stopHq(cwd); return output(options.json ? JSON.stringify(result) : `${brand()} / HQ
${result.stopped ? '✓ stopped. Jobs that were running are back in the queue' : 'It was not running'}`); }
  if (action === 'status') { const { hqStatus } = await import('../lens/hq.js'), status = await hqStatus(cwd); return output(options.json ? JSON.stringify(status) : `${brand()} / HQ
${status.running ? `✓ running at ${status.url} (process ${status.pid})` : 'Not running. Open it with: maverick hq'}`); }
  if (action === 'roles') return output(options.json ? JSON.stringify({ roles: ROLES, teams: TEAMS }, null, 2) : `${brand()} / HQ ROLES\n\n${ROLES.map(role => `${role.id.padEnd(13)}${role.role.padEnd(22)}${role.tagline}`).join('\n')}\n\nTeams\n\n${TEAMS.map(team => `${team.id.padEnd(15)}${team.tagline} (${team.roles.join(', ')})`).join('\n')}\n\nHire one with: maverick hq hire <role> [--name <name>]\nHire a team with: maverick hq team <team>`);
  if (action === 'list') {
    return withOffice(cwd, async office => {
      const { bots, problems, mode } = await office.snapshot();
      if (options.json) return output(JSON.stringify({ mode, bots, problems }, null, 2));
      return output(`${brand()} / HQ\n\n${bots.length ? bots.map(bot => `${bot.id.padEnd(16)}${bot.role.padEnd(24)}${(bot.provider || 'default engine').padEnd(16)}${access(bot)}${bot.enabled ? '' : '  (off duty)'}`).join('\n') : 'Nobody works here yet. Hire a team with: maverick hq team product-squad'}${problems.length ? `\n\nFiles that could not be read:\n${problems.map(item => `! ${item}`).join('\n')}` : ''}\n\nOpen the room with: maverick hq`);
    });
  }
  if (action === 'flows') {
    return withOffice(cwd, async office => {
      const { flows, runs, problems } = await office.flows.overview();
      if (options.json) return output(JSON.stringify({ flows: flows.map(({ map: _map, ...flow }) => flow), runs, problems }, null, 2));
      return output(`${brand()} / HQ FLOWS\n\n${flows.length ? flows.map(flow => `${flow.on ? '●' : '○'} ${flow.id.padEnd(26)}${flow.name.padEnd(30)}${flow.triggers.filter(kind => kind !== 'manual').join(', ') || 'by hand'}${flow.next[0] ? `, next ${new Date(flow.next[0]).toLocaleString()}` : ''}${flow.last[0] ? `, last run ${flow.last[0].status}` : ''}${flow.ready ? '' : '  (not ready)'}`).join('\n') : 'No flows yet. Draw one in the HQ: maverick hq'}${problems.length ? `\n\nFiles that could not be read:\n${problems.map(item => `! ${item}`).join('\n')}` : ''}\n\n● starts by itself on this machine, while the HQ is open`);
    });
  }
  if (action === 'hire') {
    const role = ROLES.find(item => item.id === target);
    if (!role) throw new Error(`choose a role: ${ROLES.map(item => item.id).join(', ')}`);
    return withOffice(cwd, async office => {
      const { id: _id, category: _category, tagline: _tagline, ...base } = role;
      const text = key => (typeof options[key] === 'string' ? options[key] : undefined);
      const bot = await office.saveBot({ ...base, ...Object.fromEntries(['name', 'provider', 'model', 'effort', 'room'].map(key => [key, text(key)]).filter(([, value]) => value)) });
      output(options.json ? JSON.stringify(bot, null, 2) : `${brand()} / HQ\n✓ ${bot.name} joined as ${bot.role} (${access(bot)})\nConfiguration: .maverick/office/bots/${bot.id}.md`);
    });
  }
  if (action === 'team') {
    if (!TEAMS.some(item => item.id === target)) throw new Error(`choose a team: ${TEAMS.map(item => item.id).join(', ')}`);
    return withOffice(cwd, async office => { const { hired } = await office.hireTeam(target); output(options.json ? JSON.stringify({ hired }) : `${brand()} / HQ\n✓ hired ${hired.join(', ')}\nOpen the room with: maverick hq`); });
  }
  if (action === 'remove') return withOffice(cwd, async office => { await office.removeBot(target); output(options.json ? JSON.stringify({ removed: target }) : `${brand()} / HQ\n✓ ${target} left the office`); });
  throw new Error('use hq [open], hq start, hq stop, hq status, hq list, hq flows, hq roles, hq hire <role>, hq team <team>, or hq remove <bot>');
}

export const hqCommands = [
  { id: 'hq', description: 'Open Maverick HQ: an office where your AI bots work in parallel, with or without a browser open.', aliases: ['office'], usage: 'hq [open|start|stop|status|list|flows|roles|hire <role>|team <team>|remove <bot>] [--port <n>] [--no-open]', run: ({ cwd, rest, options }) => hqCommand(cwd, rest, options) }
];
