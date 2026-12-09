/* FD (founding members, 9 Dec 2026): the founders' card and the library-open card.
   Loaded after js/club.js; clubHomeCard() and lockCard() in js/lessons.js call these. */
/* ---------- FD: founders and the library opened by hand ----------
   The founders' card stands in for the club card for a founder (words: Cliff's plan v2, 9 Dec 2026;
   legal check in the members hub record). "See the upgrade" opens the same club sheet as everyone. */
const FD_HELP="info@leanguitarist.com";
function founderCard(){
  if(typeof LGClub!=="undefined" && LGClub.waiting()) return clubCard(); /* after the upgrade checkout: "on its way" */
  return '<div class="card fc-card fd-card"><div class="k">Founding member</div>'+
    '<h3>Your app stays free</h3>'+
    '<p>As a founding member, the Lean Guitarist app is free for you. Core Chord Formula and its Song Library of 100+ songs are already yours.</p>'+
    '<p>Joakim\'s full lesson library is a paid upgrade, in the Lean Guitarist Club.</p>'+
    '<p class="fc-price">'+esc(CLUB_PRICE)+'</p>'+
    (LGClub.JOIN_URL?'<button class="btn fc-btn" type="button" onclick="openClub()">See the upgrade</button>':'<p class="fc-soon">Opening soon</p>')+
    '<p class="fd-help">Questions? Email '+esc(FD_HELP)+'</p>'+
    '</div>';
}
function libraryOpenCard(){
  return '<div class="card fc-card fc-in"><div class="k">Lesson library</div>'+
    '<h3>Joakim\'s lesson library is open for you</h3><p>Every lesson is open on the Lessons tab.</p></div>';
}

