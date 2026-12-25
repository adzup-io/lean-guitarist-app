// F11: the upload rules and the "can't send that" rules in js/tc-video.js.   node tests/tc-video.test.js
const { tcvNext, tcvPiece, tcvRefuse, TCV } = require('../js/tc-video.js');
let fails = 0; const eq = (m, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? 'pass ' : 'FAIL ') + m + (ok ? '' : '  got ' + JSON.stringify(a))); if (!ok) fails++; };
eq('nothing stored yet: start at 0', tcvNext(null), 0);
eq('carry on after what has arrived', tcvNext('bytes=0-262143'), 262144);
eq('an answer it can\'t read is not guessed at', tcvNext('bytes=5-9'), null);
eq('the first piece', tcvPiece(0, 1000, 400), { from: 0, end: 400, header: 'bytes 0-399/1000' });
eq('the last piece stops at the end', tcvPiece(800, 1000, 400), { from: 800, end: 1000, header: 'bytes 800-999/1000' });
eq('pieces are a multiple of 256 KB, as Mux asks', TCV.piece % 262144, 0);
eq('an empty file', !!tcvRefuse({ size: 0 }), true);
eq('not a video', /isn't a video/.test(tcvRefuse({ size: 9, type: 'image/png' })), true);
eq('a phone that gives no type is let through', tcvRefuse({ size: 9, type: '', secs: 20 }), '');
eq('exactly 5 minutes is fine', tcvRefuse({ size: 9, type: 'video/mp4', secs: 300 }), '');
eq('5:06 is too long', /longer than 5 minutes/.test(tcvRefuse({ size: 9, type: 'video/mp4', secs: 306 })), true);
eq('a length the browser can\'t tell is let through (Mux checks it)', tcvRefuse({ size: 9, type: 'video/quicktime', secs: null }), '');
eq('too big', /too big/.test(tcvRefuse({ size: TCV.bytes + 1, type: 'video/mp4' })), true);
process.exit(fails ? 1 : 0);
