// The pages of NomadGoose. This file is public: it holds no data. After signing in it asks the server for the content of
// each page and shows its <main>. Forms are sent from here, so that a refusal appears next to the form and nothing typed is lost.

const API = document.querySelector('meta[name="api"]').content;
const main = document.querySelector("main"), said = document.getElementById("said"), dialog = document.querySelector("dialog");
const OFFLINE = "连不上 NomadGoose。检查网络，再试一次。";

// Signing in. The token lives in this tab only: other sites on github.io share this origin's long-term storage.
let token = sessionStorage.getItem("token") || "";

async function call(path, options = {}) {
  const reply = await fetch(API + path, {...options, headers: {authorization: `Bearer ${token}`}}).catch(() => { throw Error(OFFLINE); });
  if (reply.status === 401) { signedOut(); throw Error("请先登录。"); }
  return reply;
}

async function open(path, body) {  // for the doors: no token yet
  const reply = await fetch(API + path, {method: "POST", body: new URLSearchParams(body)}).catch(() => { throw Error(OFFLINE); });
  if (!reply.ok) throw Error(reply.status === 409 ? await reply.text() : "出错了，再试一次。");
  return reply.json();
}

// Signed out, #/ is the front page, #/login signs in and #/join registers. Any other page asks to sign in first and opens after.
const OUTSIDE = {"/": "home", "/login": "sign-in", "/join": "setup"};

function signedIn(newToken) {
  token = newToken;
  sessionStorage.setItem("token", token);
  for (const id of Object.values(OUTSIDE)) document.getElementById(id).hidden = true;
  document.getElementById("sign-out").hidden = false;
  main.hidden = false;
  document.body.classList.remove("out");
  render();
}

function signedOut() {
  token = "";
  sessionStorage.removeItem("token");
  main.hidden = true;
  main.replaceChildren();
  document.body.classList.add("out");
  if (dialog.open) dialog.close();
  document.getElementById("sign-out").hidden = true;
  const shows = OUTSIDE[where().path] || "sign-in";
  for (const id of Object.values(OUTSIDE)) document.getElementById(id).hidden = id !== shows;
  document.title = {"sign-in": "登录 · NomadGoose", setup: "注册 · NomadGoose"}[shows] || "NomadGoose";
  scrollTo(0, 0);
  if (shows === "setup") closed();
}

async function closed() {  // there is one account for now: once it exists, registering is closed
  const state = await fetch(API + "/auth/state").then(reply => reply.json(), () => null);
  document.getElementById("closed").hidden = !state?.account;
  document.getElementById("setup-one").hidden = !!state?.account;
}

document.getElementById("sign-out").addEventListener("click", async () => {
  await call("/auth/logout", {method: "POST"}).catch(() => {});
  signedOut();
});

for (const form of document.querySelectorAll(".door form")) {
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    complain(form);
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      if (form.id === "setup-one") {
        if (values.password !== values.again) throw Error("两次输入的密码不一样。");
        signedIn((await open("/auth/setup", {name: values.name, password: values.password})).token);
        form.reset();
      } else {
        signedIn((await open("/auth/login", values)).token);
        form.reset();
      }
    } catch (error) {
      complain(form, error.message);
    }
    button.disabled = false;
  });
}

// Pages. #/leads/abc#guide shows /leads/abc from the server and opens the part called guide.

const where = () => {
  const [path, part] = (location.hash.startsWith("#/") ? location.hash.slice(1) : "/").split("#");
  return {path, part: part || ""};
};

async function render() {
  if (!token) return signedOut();
  if (where().path === "/login" || where().path === "/join") history.replaceState(null, "", "#/");
  const {path, part} = where();
  let reply;
  try {
    reply = await call(path);
  } catch (error) {
    return token && say(error.message, 0, true);
  }
  if (!reply.ok && reply.status !== 409) return say("这一页出错了。把刚才做的事告诉 Claude。", 0, true);
  const page = new DOMParser().parseFromString(await reply.text(), "text/html");
  document.title = page.title || "NomadGoose";
  main.replaceChildren(...page.querySelector("main").childNodes);
  fit(main);
  for (const link of document.querySelectorAll("nav .pages a")) {
    const to = link.getAttribute("href").slice(1);
    const here = path === to || (to !== "/" && path.startsWith(to + "/")) || (to === "/library" && path.startsWith("/files/"));
    link.toggleAttribute("aria-current", here);
  }
  remember();
  started();
  if (part) unfold(part); else if (!keepPlace) scrollTo(0, 0);
  keepPlace = false;
  loaded = Date.now();
}
let keepPlace = false;

addEventListener("hashchange", () => {
  const {path} = where();
  if (path === shown) { const {part} = where(); return part && unfold(part); }
  render();
});
let shown = "";

// Links in the server's pages point at the server. Make them lead to pages here.
function fit(part) {
  shown = where().path;
  for (const link of part.querySelectorAll("a[href]")) {
    const to = link.getAttribute("href");
    if (to.startsWith("#")) { link.setAttribute("href", `#${shown}${to}`); continue; }  // a part of this page
    if ("dialog" in link.dataset || !to.startsWith("/")) continue;
    if (to.startsWith("/files/") && !to.split("#")[0].endsWith(".md")) link.dataset.file = to;
    else link.setAttribute("href", "#" + to);
  }
}

function unfold(id) {
  const found = document.getElementById(decodeURIComponent(id));
  if (!found) return;
  if (found.tagName === "DETAILS") found.open = true;
  found.scrollIntoView();
}

// A file that is not a page: a picture or PDF opens in a new tab, a report runs in a sealed frame that cannot read this tab.
document.addEventListener("click", async event => {
  const link = event.target.closest("a[data-file]");
  if (!link) return;
  event.preventDefault();
  try {
    const reply = await call(link.dataset.file);
    if (!reply.ok) return say("打不开这个文件。", 0, true);
    const blob = await reply.blob();
    if (blob.type.startsWith("text/html")) {
      const frame = document.createElement("iframe");
      frame.sandbox = "allow-popups";
      frame.className = "report";
      frame.srcdoc = await blob.text();
      const close = document.createElement("button");
      close.textContent = "关闭";
      close.dataset.close = "";
      dialog.replaceChildren(close, frame);
      dialog.showModal();
    } else {
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
    }
  } catch (error) {
    say(error.message, 0, true);
  }
});

// Sending forms

const isNew = form => !form.elements.version;
const start = field => [...field.options].findIndex(option => option.defaultSelected);
const changed = field =>
  field.type === "checkbox" ? field.checked !== field.defaultChecked :
  field.options ? field.selectedIndex !== Math.max(0, start(field)) :
  field.value !== field.defaultValue;
const typed = form => [...form.elements].filter(field => field.name && field.type !== "hidden" && field.tagName !== "BUTTON");
const actionOf = form => form.getAttribute("action");

function say(text, undo, failed) {
  said.textContent = text;
  said.className = failed ? "failed" : "";
  if (undo) {
    const button = document.createElement("button");
    button.textContent = "撤销";
    button.onclick = () => post(`/undo/${undo}`, "").then(() => again("已撤销"), error => say(error.message, 0, true));
    said.append(" ", button);
  }
  said.hidden = false;
  clearTimeout(say.timer);
  if (!failed) say.timer = setTimeout(() => said.hidden = true, 10000);
}

// Show the page with the new data. What was open stays open, and an answer that is being written stays written.
let before = null;
function again(text, undo, next) {
  if (waiting) { dialog.close(); return say(text, undo); }  // the page is renewed when the AI has answered
  const written = [];
  for (const form of main.querySelectorAll("form.write")) {
    if (!isNew(form) || "sending" in form.dataset) continue;
    for (const field of typed(form).filter(changed)) written.push([actionOf(form), field.name, field.value]);
    form.dataset.sending = "";
  }
  before = {said: [text, undo], written, open: [...main.querySelectorAll("details[id]")].map(one => [one.id, one.open])};
  if (dialog.open) dialog.close();
  if (next && location.hash !== "#" + next) { location.hash = "#" + next; return; }
  keepPlace = true;
  render();
}

function remember() {
  if (!before) return;
  say(...before.said);
  for (const [action, name, value] of before.written) {
    const form = [...main.querySelectorAll("form")].find(one => actionOf(one) === action);
    if (form?.elements[name]) form.elements[name].value = value;
  }
  for (const [id, open] of before.open) if (document.getElementById(id)) document.getElementById(id).open = open;
  before = null;
}

// The AI takes up to a minute: show that it is working, and ask it one thing at a time.
let waiting = 0;
function wait(form, button) {
  const buttons = [...document.querySelectorAll("form[data-wait]")].flatMap(one => [...one.elements]).filter(field => field.tagName === "BUTTON");
  const text = button.textContent, began = Date.now();
  const show = () => button.textContent = `${form.dataset.wait}… ${Math.round((Date.now() - began) / 1000)} 秒`;
  buttons.forEach(one => one.disabled = true);
  show();
  waiting = setInterval(show, 1000);
  return () => {
    clearInterval(waiting);
    waiting = 0;
    buttons.forEach(one => one.disabled = false);
    button.textContent = text;
  };
}

async function post(url, body) {
  const reply = await call(url, {method: "POST", body});
  if (!reply.ok) throw Error(reply.status === 409 ? await reply.text() : "没有保存：程序出错了。把刚才做的事告诉 Claude。");
  return reply.json();
}

function complain(form, text) {
  form.querySelector(".error")?.remove();
  if (!text) return;
  const line = document.createElement("p");
  line.className = "error";
  line.setAttribute("role", "alert");
  line.textContent = text;
  form.append(line);
}

async function send(form, button) {
  const body = new URLSearchParams();
  for (const field of form.elements) {
    if (!field.name || field.tagName === "BUTTON") continue;
    if (field.type === "hidden" || isNew(form) || changed(field)) body.append(field.name, field.type === "checkbox" ? +field.checked : field.value);
  }
  if (button?.name) body.append(button.name, button.value);
  complain(form);
  const ready = "wait" in form.dataset ? wait(form, button) : () => {};
  try {
    const {version, undo} = await post(actionOf(form), body).finally(ready);
    if (version) for (const one of document.forms) if (actionOf(one) === actionOf(form)) one.elements.version.value = version;
    for (const field of typed(form)) {
      if (field.type === "checkbox") field.defaultChecked = field.checked;
      else if (field.options) [...field.options].forEach(option => option.defaultSelected = option.selected);
      else if (field.value === body.get(field.name) || !body.has(field.name)) field.defaultValue = field.value;
    }
    const text = form.dataset.said || "已保存";
    if (!("stay" in form.dataset)) return again(text, undo, form.dataset.next);  // still marked as sending, so a second click saves nothing
    say(text, undo);
  } catch (error) {
    complain(form, error.message);
    if ("auto" in form.dataset) for (const field of typed(form)) if (field.options) field.selectedIndex = Math.max(0, start(field));
  }
  delete form.dataset.sending;
}

// One at a time: the second change of a row needs the version that the first one returns.
let queue = Promise.resolve();
document.addEventListener("submit", event => {
  const form = event.target;
  if (form.closest(".door") || form.getAttribute("method") !== "post") return;
  event.preventDefault();
  if ("sending" in form.dataset && !("auto" in form.dataset)) return;
  form.dataset.sending = "";
  if ("wait" in form.dataset) return send(form, event.submitter);
  queue = queue.then(() => send(form, event.submitter));
});

document.addEventListener("change", event => {
  if (event.target.form && "auto" in event.target.form.dataset) event.target.form.requestSubmit();
});

const unsaved = () => [...main.querySelectorAll("form")].some(form => !("sending" in form.dataset) && typed(form).some(changed));
addEventListener("beforeunload", event => {
  if (unsaved()) event.preventDefault();
});

// A page that was left open shows old tasks and an old date: renew it when the reader comes back.
let loaded = Date.now();
document.addEventListener("visibilitychange", () => {
  const amounts = [...document.querySelectorAll(".pot input:not([name])")].some(field => field.value);
  if (token && !document.hidden && Date.now() - loaded > 600000 && !waiting && !dialog.open && !amounts && !unsaved()) { keepPlace = true; render(); }
});

document.addEventListener("click", async event => {
  if (event.target.closest("[data-close]")) {
    if (dialog.open) dialog.close(); else history.back();
  }
  const link = event.target.closest("a[data-dialog]");
  if (!link || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  try {
    const reply = await call(link.getAttribute("href"));
    const found = new DOMParser().parseFromString(await reply.text(), "text/html").querySelector("main");
    dialog.replaceChildren(...found.childNodes);
    fit(dialog);
    shown = where().path;
    dialog.showModal();
  } catch (error) {
    say(error.message, 0, true);
  }
});
dialog.addEventListener("close", () => dialog.replaceChildren());

// What some pages do once they are shown.
let following = 0, writing = 0;
function started() {
  clearInterval(following);
  clearInterval(writing);

  // 接单: the search runs on the server. Show what it says until it is over.
  const search = main.querySelector("#search[data-running]");
  if (search) following = setInterval(async () => {
    const reply = await call("/leads").then(reply => reply.ok ? reply.text() : "", () => "");
    const now = new DOMParser().parseFromString(reply, "text/html").getElementById("search");
    if (!now) return complain(search, OFFLINE);
    if (!("running" in now.dataset)) {
      clearInterval(following);
      if ("over" in now.dataset && !unsaved() && !dialog.open) return again("找完了");
    }
    search.replaceChildren(...now.childNodes);
    fit(search);
    if (!("running" in now.dataset || "over" in now.dataset)) complain(search, "NomadGoose 重新启动过，这次没找完。可以再找一次。");
  }, 2000);

  // A page that was reloaded while the AI was writing: show the answer when it is there, so that nobody pays for it twice.
  if (main.querySelector("[data-busy]")) writing = setInterval(async () => {
    if (!waiting) say("AI 还在写上一次的内容，写好会自动出现。");
    const reply = await call(where().path).then(reply => reply.ok ? reply.text() : "data-busy>", () => "data-busy>");
    if (reply.includes("data-busy>")) return;
    clearInterval(writing);
    again("AI 写完了");
  }, 2000);

  // 今天: the quick entry asks for what its kind needs.
  const kind = document.getElementById("kind");
  if (kind) {
    const choose = () => {
      document.getElementById("quick-task").hidden = kind.value !== "task";
      const money = document.getElementById("quick-money");
      money.hidden = kind.value === "task";
      if (!money.hidden) money.elements.type.value = kind.value;
    };
    kind.addEventListener("change", choose);
    choose();
  }

  // 资金: the amounts have no name, so they are never sent. Only the percentage is.
  const number = field => field.value.trim() === "" ? NaN : Number(field.value.replace(/[,，\s]/g, ""));
  const pots = [...main.querySelectorAll(".pot")];
  for (const pot of pots) {
    const need = pot.querySelector("[data-need]"), have = pot.querySelector("[data-have]");
    pot.addEventListener("input", () => {
      const goal = number(need) * need.dataset.need;
      const percent = goal === 0 ? 100 : Math.max(0, Math.min(100, Math.floor(100 * number(have) / goal)));
      if (Number.isFinite(percent)) {
        pot.elements.percent.value = percent;
        pot.querySelector("output").textContent = `${percent}%`;
        pot.querySelector("progress").value = percent;
        pot.dataset.filled = "";
      }
      const total = pots.map(one => number(one.querySelector("[data-have]"))).filter(Number.isFinite).reduce((a, b) => a + b, 0);
      document.getElementById("pots-total").textContent = `四份加起来已经有 ${total.toLocaleString()}，应该和你实际的存款一样。`;
    });
  }
  document.getElementById("save-pots")?.addEventListener("click", () => {
    const filled = pots.filter(pot => "filled" in pot.dataset);
    if (!filled.length) say("先填需要多少、已经有多少。", 0, true);
    for (const pot of filled) { delete pot.dataset.filled; pot.requestSubmit(); }
  });
}

// A drafted reply goes to the clipboard, or into the answer when it is for practice.
document.addEventListener("click", event => {
  const button = event.target.closest("[data-copy]");
  if (!button) return;
  const text = button.parentElement.querySelector(".said").textContent, answer = document.getElementById(button.dataset.copy);
  if (answer) { answer.value = text; answer.focus(); }
  else navigator.clipboard.writeText(text).then(() => say("已复制"), () => say("没有复制成功。选中文字，自己复制。", 0, true));
});

render();
