"use strict";

(() => {
  const button = document.querySelector("#theme");
  if (!button) return;
  const choices = {light:"Világos", dark:"Sötét", system:"Rendszerbeállítás"};
  const order = Object.keys(choices);
  const system = matchMedia("(prefers-color-scheme: dark)");
  let choice;
  try { choice = localStorage.getItem("koncsag-theme"); } catch { /* Session only. */ }
  if (!order.includes(choice)) choice = "system";
  const next = () => order[(order.indexOf(choice) + 1) % order.length];
  function apply() {
    document.documentElement.dataset.theme = choice === "system" ? (system.matches ? "dark" : "light") : choice;
    button.dataset.choice = choice;
    button.title = `Megjelenés: ${choices[choice]}. Következő: ${choices[next()]}.`;
    button.setAttribute("aria-label", button.title);
  }
  button.addEventListener("click", () => {
    choice = next();
    try { localStorage.setItem("koncsag-theme", choice); } catch { /* Session only. */ }
    apply();
  });
  system.addEventListener("change", apply);
  apply();
})();
