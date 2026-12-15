import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import act1 from "../data/campaign/act1.json";
import areas from "../data/campaign/areas.json";
import { initPlanner, renderPlanner, switchView } from "./planner-ui";
import { levelAdvice, nextStep, stepIndexFor, type ActGuide, type GameState } from "./guide";

const guides: ActGuide[] = [act1 as ActGuide];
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
  const guide = guides.find((g) => stepIndexFor(g, s.area_id) >= 0);
  const idx = guide ? stepIndexFor(guide, s.area_id) : -1;
  const step = guide && idx >= 0 ? guide.steps[idx] : undefined;

  $("act").textContent = area ? `Act ${area.act}` : s.area_id ?? "Waiting for the game…";
  $("zone").textContent = step?.title ?? s.area_name ?? area?.name ?? "—";

  const lv = $("level");
  if (s.level != null && s.area_level != null) {
    const a = levelAdvice(s.level, s.area_level, step?.boss);
    lv.className = `level ${a.verdict}`;
    lv.textContent = `Level ${s.level} · area ${s.area_level} · target ${a.target[0]}–${a.target[1]}. ${a.text}`;
  } else {
    lv.className = "level";
    lv.textContent = s.area_level != null ? `Area level ${s.area_level}` : "";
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
