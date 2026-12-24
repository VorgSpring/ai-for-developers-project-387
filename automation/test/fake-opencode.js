import { text } from 'node:stream/consumers';

const prompt = await text(process.stdin);
const emit = (value) =>
  console.log(JSON.stringify({ type: 'text', part: { type: 'text', text: value } }));

if (prompt === 'fail') process.exit(1);
if (prompt === 'silent') process.exit(0);
if (prompt === 'hang') setInterval(() => {}, 1000);

emit('Reading the code');
console.log(JSON.stringify({ type: 'step_finish', part: {} }));
emit(JSON.stringify({ prompt, env: process.env }));
