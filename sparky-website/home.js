const flyouts = Array.from(document.querySelectorAll(".flyout"));
function closeMenus(except) {
  for (const menu of flyouts) {
    if (menu !== except) menu.open = false;
  }
}
for (const menu of flyouts) {
  menu.addEventListener("toggle", () => {
    if (menu.open) closeMenus(menu);
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.open) {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });
}
document.addEventListener("click", (event) => {
  if (!event.target.closest(".flyout") || event.target.closest("a")) closeMenus();
});
document.addEventListener("focusin", (event) => closeMenus(event.target.closest(".flyout")));

// The full-size links still open the original captures without scripting.
const tour = document.querySelector(".tour");
const panels = Array.from(tour.querySelectorAll("[data-tour-view]"));
panels.forEach((panel, index) => {
  panel.querySelector(".tour-next").addEventListener("click", () => {
    const next = panels[(index + 1) % panels.length];
    tour.classList.add("exploring");
    panel.hidden = true;
    next.hidden = false;
    next.querySelector(".hero-shot a").focus({ preventScroll: true });
    next.scrollIntoView({ block: "start" });
  });
});
tour.classList.add("is-guided");

const copyButton = document.querySelector(".copy");
const choices = document.querySelectorAll(".choices button");
const chosenPrompt = () => document.querySelector(".speech p:not([hidden])");
let clearNotice;
let lastCopy = 0;

for (const choice of choices) {
  choice.addEventListener("click", () => {
    for (const option of choices) {
      const selected = option === choice;
      option.setAttribute("aria-pressed", String(selected));
      document.getElementById(option.getAttribute("aria-controls")).hidden = !selected;
    }
    lastCopy++;
    clearTimeout(clearNotice);
    copyButton.textContent = "Copy prompt";
    document.querySelector(".requests").classList.add("tried");
  });
}

copyButton.addEventListener("click", async () => {
  const request = ++lastCopy;
  const prompt = chosenPrompt();
  clearTimeout(clearNotice);
  try {
    await navigator.clipboard.writeText(prompt.textContent);
    if (lastCopy !== request) return;
    copyButton.textContent = "Copied";
  } catch {
    if (lastCopy !== request) return;
    window.getSelection()?.selectAllChildren(prompt);
    copyButton.textContent = "Copy the selected text";
  }
  clearNotice = setTimeout(() => { copyButton.textContent = "Copy prompt"; }, 2300);
});

const viewer = document.querySelector("#viewer");
const pane = viewer.querySelector(".viewer-scroll");
const zoom = viewer.querySelector(".zoom");
const fullImage = pane.querySelector("img");
function setZoom(enabled) {
  pane.classList.toggle("zoomed", enabled);
  zoom.setAttribute("aria-pressed", String(enabled));
  zoom.textContent = enabled ? "Fit image" : "Zoom in";
  pane.scrollTop = 0;
  pane.scrollLeft = 0;
}

if (typeof viewer.showModal === "function") {
  for (const capture of document.querySelectorAll("[data-view]")) {
    capture.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      viewer.querySelector("#viewer-title").textContent = capture.dataset.view;
      const image = capture.querySelector("img");
      fullImage.alt = image.alt;
      fullImage.src = image.currentSrc || image.src;
      setZoom(false);
      viewer.showModal();
    });
  }
  zoom.addEventListener("click", () => setZoom(!pane.classList.contains("zoomed")));
  viewer.addEventListener("click", (event) => {
    if (event.target === viewer) viewer.close();
  });
}
