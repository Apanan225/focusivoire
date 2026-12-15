// Home page: countdown to the written BAC and BEPC exams (official 2027 calendar,
// Ministère de l'Éducation nationale de Côte d'Ivoire). Abidjan is on UTC all year.
// Update EXAMS each school year when the new calendar is published.
const EXAMS = [
  { id: "bac", start: "2027-06-14T08:00:00Z", end: "2027-06-18T18:00:00Z" },
  { id: "bepc", start: "2027-07-05T08:00:00Z", end: "2027-07-09T18:00:00Z" },
];

const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

function render() {
  const now = Date.now();
  let shown = 0;
  for (const exam of EXAMS) {
    const card = document.getElementById(`exam-${exam.id}`);
    if (!card) continue;
    const start = Date.parse(exam.start);
    const end = Date.parse(exam.end);
    card.hidden = now > end;
    if (card.hidden) continue;
    shown++;
    const big = card.querySelector(".exam-days");
    const rest = card.querySelector(".exam-rest");
    if (now >= start) {
      big.textContent = "C'est parti";
      rest.textContent = "Bon courage à tous les candidats !";
      continue;
    }
    const mins = Math.floor((start - now) / 60000);
    const days = Math.floor(mins / 1440);
    big.textContent = days > 0 ? `J-${days}` : "Demain";
    rest.textContent = days > 0
      ? `${plural(days, "jour")}, ${plural(Math.floor((mins % 1440) / 60), "heure")} et ${plural(mins % 60, "minute")}`
      : `${plural(Math.floor(mins / 60), "heure")} et ${plural(mins % 60, "minute")}`;
  }
  document.getElementById("examens").hidden = shown === 0;
}

render();
setInterval(render, 30000);
