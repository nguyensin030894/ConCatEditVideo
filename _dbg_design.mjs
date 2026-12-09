import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { askAI } from './server/ai.js';

const guide = fs.readFileSync('server/videoagent/design-guide.md', 'utf8');
const example = fs.readFileSync('server/videoagent/designs/khung-chat.mjs', 'utf8');
const system = `${guide}\n\n## Ví dụ một thiết kế hoàn chỉnh (chỉ để học cách viết, KHÔNG sao chép bố cục)\n\n${example}`;
const job = JSON.parse(fs.readFileSync('data/agent/jobs/883a1508dd84/job.json', 'utf8'));
const user = `Chủ đề video: ${job.topic}\n\nCác cảnh: ${job.scenes.map((s, i) => `${i + 1}. ${s.title}${s.cards?.length ? ` [${s.cards.join(' | ')}]` : ''}`).join(' ; ')}\n\nHãy nghĩ một ý tưởng hình ảnh hợp chủ đề này rồi viết file thiết kế hoàn chỉnh.`;
const dir = 'data/agent/dbg'; fs.mkdirSync(dir, { recursive: true });
let extra = '';
for (let n = 1; n <= 3; n++) {
  const reply = await askAI('deepseek')(system, user + extra);
  const code = reply.replace(/^```(?:\w+)?\s*/m, '').replace(/```\s*$/m, '').trim();
  fs.writeFileSync(path.join(dir, `d${n}.mjs`), code);
  fs.writeFileSync(path.join(dir, 'design.mjs'), code);
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ output: 'v', design: 'design.mjs', reuseStyle: true, scenes: job.scenes }));
  const r = spawnSync(process.execPath, ['server/videoagent/engine.mjs', path.join(dir, 'project.json'), 'check'], { env: { ...process.env, AGENT_RUNTIME: path.resolve('data/agent/runtime'), AGENT_HISTORY: path.resolve(dir, 'h.json') }, encoding: 'utf8' });
  console.log('attempt', n, 'exit', r.status, '\n', (r.stdout + r.stderr).split('\n').filter((l) => l.trim()).slice(-6).join('\n'));
  if (!r.status) break;
  extra = `\n\nBản vừa rồi bị lỗi khi chạy thử, hãy sửa và trả lại toàn bộ file:\n${(r.stderr || r.stdout).slice(-600)}`;
}
