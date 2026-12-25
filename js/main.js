/* ============ INIT ============ */
document.getElementById("search").addEventListener("input",e=>{songFilter.q=e.target.value;renderSongs();});
renderNav(); renderChords(); renderGenreChips(); renderFilterChips(); renderSongs();
renderStrumChord(); renderPatterns(); renderPractice(); renderFinger(); renderCampfire(); renderSongbook();
renderTools(); renderHome();
initSupabase();
/* sw.js also keeps repeat visits from asking for every file again: CLAUDE.md, "Requests cost credits" */
if("serviceWorker" in navigator){window.addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));}
