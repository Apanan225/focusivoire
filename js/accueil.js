// Home page: the problem-of-the-week banner shows the current puzzle's title and time left.
import { sb } from "./app.js";
import { timeLeft } from "./enigme.js";

// The query builder only has then(), not catch(): .catch() here used to stop this whole script.
const { data } = await sb.rpc("problemes_publics").then((r) => r, () => ({ data: null }));
const open = data?.find((p) => p.ouvert);
if (open) {
  document.getElementById("defi-title").textContent = open.titre;
  document.getElementById("defi-time").textContent = ` · ${timeLeft(open.fin)}`;
}
