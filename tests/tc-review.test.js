// F11: the rules behind the video review screen in js/tc-review.js, and that the off switch is off.   node tests/tc-review.test.js
const { tcTime, tcLabel, tcSort, tcStep, tcReached, tcSection, tcShapes, tcSvg, TC_COLORS } = require('../js/tc-review.js');
const fs = require('fs'), path = require('path');
let fails = 0; const eq = (m, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? 'pass ' : 'FAIL ') + m + (ok ? '' : '  got ' + JSON.stringify(a))); if (!ok) fails++; };
const N = [{ id: 1, a: 86 }, { id: 2, a: 41, b: 58 }, { id: 3, a: null }, { id: 4, a: 18 }], ids = l => l.map(n => n.id);
eq('times', [0, 9.99, 61, 300].map(tcTime), ['0:00', '0:09', '1:01', '5:00']);
eq('labels', N.map(tcLabel), ['1:26', '0:41 to 0:58', 'Whole video', '0:18']);
eq('whole-video comments first, then by time', ids(tcSort(N)), [3, 4, 2, 1]);
eq('next and previous comment', [tcStep(N, 41, 1).id, tcStep(N, 41, -1).id, tcStep(N, 90, 1)], [1, 4, null]);
eq('stops at the comment it reaches, once', [tcReached(N, 17.9, 18.1).id, tcReached(N, 18, 19)], [4, null]);
eq('a backwards section is turned round', tcSection(20, 10, 60), { a: 10, b: 20 });
eq('a section stays in the video, half a second at least', tcSection(59.9, 80, 60), { a: 59.5, b: 60 });
eq('a drawing with an unknown tool, colour or point is cleaned', tcShapes([{ k: 'script', p: [[0, 0], [1, 1]] }, { k: 'box', c: 'red"/><script>', p: [[-1, 0], [.5, .5], [2, 'x'], [1, 3]] }, null]), [{ k: 'box', c: TC_COLORS[0], p: [[0, 0], [1, 1]] }]);
eq('nothing but shapes reaches the page', /script|onload/.test(tcSvg([{ k: 'pen', c: '"><script>', p: [[0, 0], [1, 1]] }], 100, 100)), false);
/* switching it on is Cliff's decision: this test is changed in the same pull request */
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
eq('the app\'s switch is off and there is no checkout', [/const TC_ON=false;/.test(src('js/teacher-check.js')), /checkout:""/.test(src('js/teacher-check.js'))], [true, true]);
eq('the job file is what its maker writes', src('tools/n8n/f11-teacher-check.json') === require('../tools/n8n/f11-teacher-check.make.js').text, true);
eq('the jobs are in test mode', [/const LIVE = false;/.test(src('tools/n8n/f11-teacher-check.make.js')), /paymentMode=live/.test(src('tools/n8n/f11-teacher-check.json'))], [true, false]);
process.exit(fails ? 1 : 0);
