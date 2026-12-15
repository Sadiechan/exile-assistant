import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import act1 from "../data/campaign/act1.json";
import act2 from "../data/campaign/act2.json";
import act3 from "../data/campaign/act3.json";
import act4 from "../data/campaign/act4.json";
import act5 from "../data/campaign/act5.json";
import act6 from "../data/campaign/act6.json";
import areas from "../data/campaign/areas.json";
import { initGear } from "./gear-ui";
import { initPlanner, renderPlanner, switchView } from "./planner-ui";
import { levelAdvice, locate, nextStep, type ActGuide, type GameState } from "./guide";

const guides = [act1, act2, act3, act4, act5, act6] as ActGuide[];
const areaById = new Map((areas as { id: string; name: string; act: number }[]).map((a) => [a.id, a]));

const $ = (id: string) => document.getElementById(id)!;

function list(el: HTMLElement, items: string[]) {
  el.replaceChildren(
    ...items.map((t) => {
      const li = document.createElement("li");
      li.textContent = t;
      return li;
    }),
  );
}

function render(s: GameState) {
  const area = s.area_id ? areaById.get(s.area_id) : undefined;
  const found = locate(guides, s);
  const guide = found?.guide;
  const idx = found?.index ?? -1;
  const step = found?.step;
  const act = guide?.act ?? area?.act;

  $("act").textContent = act != null ? `Act ${act}` : s.area_id ?? "Waiting for the game…";
  $("zone").textContent = (step?.title ?? s.area_name ?? area?.name ?? "—") + (step?.flexible ? " · any order" : "");

  const lv = $("level");
  if (s.level != null && s.area_level != null && !step?.town) {
    const a = levelAdvice(s.level, s.area_level, step?.boss);
    lv.className = `level ${a.verdict}`;
    lv.textContent = `Level ${s.level} · area ${s.area_level} · target ${a.target[0]}–${a.target[1]}. ${a.text}`;
  } else {
    lv.className = "level";
    lv.textContent = step?.town ? (s.level != null ? `Level ${s.level} · town` : "") : s.area_level != null ? `Area level ${s.area_level}` : "";
  }

  list($("objectives"), step?.objectives ?? []);
  list($("rewards"), (step?.rewards ?? []).filter((r) => r.required).map((r) => `★ ${r.text}`));
  $("next").textContent = guide && idx >= 0 ? nextStep(guide, idx)?.title ?? "End of act" : "—";
}

type UpdateStatus =
  | { status: "up_to_date" }
  | { status: "available"; version: string }
  | { status: "installing"; version: string }
  | { status: "error"; message: string };

function renderUpdate(u: UpdateStatus) {
  const el = $("update");
  el.hidden = u.status === "up_to_date";
  if (u.status === "available") {
    el.textContent = `Update ${u.version} available.`;
    const b = document.createElement("button");
    b.textContent = "Install";
    b.addEventListener("click", () => invoke("install_update"));
    el.append(b);
    el.append(" (edit mode: Ctrl+Alt+E)");
  } else if (u.status === "installing") {
    el.textContent = `Installing ${u.version}… the overlay will restart.`;
  } else if (u.status === "error") {
    el.textContent = `Update check failed: ${u.message}`;
  }
}

window.addEventListener("DOMContentLoaded", async () => {
  initPlanner();
  void initGear();
  const first = await invoke<GameState>("get_state");
  render(first);
  renderPlanner(first);
  await listen<GameState>("game-state", (e) => {
    render(e.payload);
    renderPlanner(e.payload);
  });
  await listen("switch-view", () => switchView());
  await listen<boolean>("interactive-changed", (e) => {
    const m = $("mode");
    m.textContent = e.payload ? "edit mode" : "game mode";
    m.classList.toggle("on", e.payload);
    $("overlay").classList.toggle("edit", e.payload);
  });
  $("close").addEventListener("click", () => invoke("quit"));
  await listen<UpdateStatus>("update-status", (e) => renderUpdate(e.payload));
  await listen("log-missing", () => {
    $("act").textContent = "Client.txt not found";
  });
});
