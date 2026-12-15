// Home page: the problem-of-the-week banner shows the current puzzle's title and time left.
import { sb } from "./app.js";
import { timeLeft } from "./enigme.js";

const { data } = await sb.rpc("problemes_publics").catch(() => ({ data: null }));
const open = data?.find((p) => p.ouvert);
if (open) {
  document.getElementById("defi-title").textContent = open.titre;
  document.getElementById("defi-time").textContent = ` · ${timeLeft(open.fin)}`;
}
