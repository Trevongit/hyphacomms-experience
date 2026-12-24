(function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";
  var timers = Object.create(null);
  var watch = { elapsed: 0, duration: 68, playing: false, speed: 1, voice: false };
  var hub = false;
  var linked = true;
  var teamIndex = 0;
  var teamPlaying = false;
  var scene = "connect";

  var captions = [
    { at: 0, kicker: "Opening", text: "Imagine your computer as its own little world." },
    { at: 8, kicker: "Ownership", text: "Your conversations belong to you. Another computer can work with yours." },
    { at: 18, kicker: "Resilience", text: "When the connection goes quiet, your world does not have to stop." },
    { at: 30, kicker: "A direct path", text: "A private mesh can carry a note without a central hub." },
    { at: 44, kicker: "Working together", text: "A person, a builder, and a reviewer can finish one small piece of work." },
    { at: 56, kicker: "Honest scope", text: "Some paths are illustrated, some are gated, and some are only a roadmap." }
  ];

  var teamSteps = [
    { title: "A person sets one small goal", detail: "The goal is bounded: keep working if the path goes quiet, and label anything that is only a sketch." },
    { title: "A builder makes the change", detail: "The builder finishes the piece on their own computer and leaves a clear record of what changed." },
    { title: "A reviewer checks it", detail: "The reviewer looks for a mismatch between a sketch and a real claim, and asks for a clearer label." },
    { title: "The builder adjusts that label", detail: "Only the unclear label changes. The rest of the work stays as it was." },
    { title: "The person sees a completed check", detail: "The loop closes when the record matches the claim. This walkthrough is an illustration." }
  ];

  function $(id) { return document.getElementById(id); }

  function clearTimer(name) {
    if (timers[name]) {
      clearInterval(timers[name]);
      timers[name] = 0;
    }
  }

  function stopSpeech() {
    try {
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    } catch (err) { /* speech is optional */ }
  }

  function viewOpen(name) {
    var panel = $("view-" + name);
    return panel && !panel.hidden && !document.hidden;
  }

  function sceneOpen(name) {
    return viewOpen("explore") && scene === name;
  }

  function stopAmbient() {
    clearTimer("watch");
    clearTimer("team");
    clearTimer("poll");
    watch.playing = false;
    teamPlaying = false;
    stopSpeech();
    paintWatchButton();
    paintTeamButton();
    paintPollButton();
  }

  function every(name, ms, fn, live) {
    clearTimer(name);
    if (document.hidden || !live()) return;
    timers[name] = setInterval(function () {
      if (document.hidden || !live()) {
        clearTimer(name);
        if (name === "poll") paintPollButton();
        if (name === "team") {
          teamPlaying = false;
          paintTeamButton();
        }
        if (name === "watch") {
          watch.playing = false;
          stopSpeech();
          paintWatchButton();
        }
        return;
      }
      fn();
    }, ms);
  }

  function setPressed(button, on) {
    button.setAttribute("aria-pressed", on ? "true" : "false");
  }

  function focusPanel(panel) {
    if (!panel) return;
    panel.tabIndex = -1;
    panel.focus();
  }

  function selectTab(list, buttons, current, attr) {
    buttons.forEach(function (button) {
      var on = button === current;
      button.setAttribute(attr, on ? "true" : "false");
      button.tabIndex = on ? 0 : -1;
    });
  }

  function showView(name, focusIt) {
    ["watch", "explore", "investigate"].forEach(function (view) {
      var panel = $("view-" + view);
      var tab = $("tab-" + view);
      var on = view === name;
      panel.hidden = !on;
      tab.setAttribute("aria-selected", on ? "true" : "false");
      tab.tabIndex = on ? 0 : -1;
    });
    if (name !== "watch") {
      watch.playing = false;
      clearTimer("watch");
      stopSpeech();
      paintWatchButton();
    }
    if (name !== "explore") {
      teamPlaying = false;
      clearTimer("team");
      clearTimer("poll");
      paintTeamButton();
    }
    mountPictures();
    if (focusIt) focusPanel($("view-" + name));
  }

  function artFor(name) {
    if (name === "team") return "art/workshop.webp";
    if (name === "recover" || name === "investigate") return "art/bridge.webp";
    return "art/valley.webp";
  }

  function mountPictures() {
    var quiet = document.body.dataset.quiet === "true";
    document.querySelectorAll(".land-photo").forEach(function (img) {
      var land = img.closest(".land");
      var which = "valley";
      if (land && land.id === "explore-land") which = scene;
      if (land && land.closest("#view-investigate")) which = "investigate";
      var src = artFor(which);
      if (quiet) {
        img.removeAttribute("src");
      } else if (img.getAttribute("src") !== src) {
        img.src = src;
      }
    });
  }

  function showScene(name, focusIt) {
    scene = name;
    document.querySelectorAll(".scene").forEach(function (panel) {
      panel.hidden = panel.id !== "scene-" + name;
    });
    document.querySelectorAll(".scene-tab").forEach(function (tab) {
      var on = tab.dataset.scene === name;
      tab.setAttribute("aria-selected", on ? "true" : "false");
      tab.tabIndex = on ? 0 : -1;
    });
    if (name !== "team") {
      teamPlaying = false;
      clearTimer("team");
      paintTeamButton();
    }
    if (name !== "wake") {
      clearTimer("poll");
      paintPollButton();
    }
    mountPictures();
    if (focusIt) focusPanel($("scene-" + name));
  }

  function wireTabs(listSelector, buttonSelector, onPick) {
    var list = document.querySelector(listSelector);
    list.addEventListener("keydown", function (event) {
      var buttons = Array.prototype.slice.call(list.querySelectorAll(buttonSelector));
      var index = buttons.indexOf(document.activeElement);
      if (index < 0) return;
      var next = index;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % buttons.length;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + buttons.length) % buttons.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = buttons.length - 1;
      else return;
      event.preventDefault();
      buttons[next].focus();
      buttons[next].click();
    });
    list.querySelectorAll(buttonSelector).forEach(function (button) {
      button.addEventListener("click", function () { onPick(button); });
    });
  }

  function captionAt(elapsed) {
    var current = captions[0];
    captions.forEach(function (item) {
      if (elapsed >= item.at) current = item;
    });
    return current;
  }

  function formatTime(total) {
    var sec = Math.max(0, Math.floor(total));
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }

  function paintWatchButton() {
    var button = $("watch-play");
    if (watch.playing) button.textContent = "Pause the story";
    else if (watch.elapsed >= watch.duration) button.textContent = "Play again";
    else button.textContent = "Play the story";
  }

  function paintWatch() {
    var item = captionAt(watch.elapsed);
    $("caption-kicker").textContent = item.kicker;
    $("caption-text").textContent = item.text;
    $("watch-time").textContent = formatTime(watch.elapsed) + " / " + formatTime(watch.duration);
    var scrub = $("watch-scrub");
    scrub.value = String(Math.round(watch.elapsed));
    scrub.setAttribute("aria-valuenow", String(Math.round(watch.elapsed)));
    paintWatchButton();
  }

  function speak(text) {
    if (!watch.voice || !watch.playing) return;
    try {
      if (!window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      var utter = new SpeechSynthesisUtterance(text);
      utter.rate = watch.speed;
      utter.lang = "en";
      window.speechSynthesis.speak(utter);
    } catch (err) { /* speech is optional */ }
  }

  var lastCaption = "";
  function tickWatch() {
    watch.elapsed = Math.min(watch.duration, watch.elapsed + 0.25 * watch.speed);
    var item = captionAt(watch.elapsed);
    if (item.text !== lastCaption) {
      lastCaption = item.text;
      speak(item.text);
    }
    paintWatch();
    if (watch.elapsed >= watch.duration) {
      watch.playing = false;
      clearTimer("watch");
      stopSpeech();
      paintWatchButton();
    }
  }

  function playWatch(on) {
    watch.playing = on && watch.elapsed < watch.duration;
    clearTimer("watch");
    if (!watch.playing) {
      stopSpeech();
      paintWatchButton();
      return;
    }
    if (watch.elapsed >= watch.duration) watch.elapsed = 0;
    lastCaption = "";
    paintWatch();
    every("watch", 250, tickWatch, function () { return viewOpen("watch") && watch.playing; });
  }

  function svgEl(name, attrs) {
    var node = document.createElementNS(NS, name);
    Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  }

  function paintDiagram() {
    var from = $("node-from").value;
    var to = $("node-to").value;
    var host = $("link-diagram");
    host.replaceChildren();
    var svg = svgEl("svg", { viewBox: "0 0 640 150" });
    var title = svgEl("title", {});
    title.textContent = hub ? "Illustration of a central hub between two places" : "Illustration of a direct private mesh path";
    svg.appendChild(title);
    if (hub) {
      svg.appendChild(svgEl("path", { d: "M120 78 C200 30 250 30 320 48", fill: "none", stroke: "#a33b32", "stroke-width": "3", "stroke-dasharray": "6 5" }));
      svg.appendChild(svgEl("path", { d: "M320 48 C390 30 450 30 520 78", fill: "none", stroke: "#a33b32", "stroke-width": "3", "stroke-dasharray": "6 5" }));
    } else {
      svg.appendChild(svgEl("path", { d: "M130 78 C240 40 400 110 510 78", fill: "none", stroke: "#1d6b45", "stroke-width": "4" }));
    }
    [[90, from], [470, to]].forEach(function (place) {
      svg.appendChild(svgEl("rect", { x: String(place[0]), y: "48", width: "120", height: "58", rx: "16", fill: "#fffaf1", stroke: "#1d6b45" }));
      var label = svgEl("text", { x: String(place[0] + 60), y: "82", "text-anchor": "middle", fill: "#14281f", "font-size": "18" });
      label.textContent = place[1];
      svg.appendChild(label);
    });
    if (hub) {
      svg.appendChild(svgEl("rect", { x: "250", y: "18", width: "140", height: "36", rx: "12", fill: "#fff1f0", stroke: "#a33b32" }));
    }
    var pathLabel = svgEl("text", { x: "320", y: "132", "text-anchor": "middle", fill: "#3d5649", "font-size": "14" });
    pathLabel.textContent = hub ? "Central hub — one dependency" : "private mesh — both places keep a copy";
    svg.appendChild(pathLabel);
    host.appendChild(svg);
    host.setAttribute("aria-label", pathLabel.textContent);
  }

  function addLog(list, text) {
    var li = document.createElement("li");
    li.textContent = text;
    list.prepend(li);
    while (list.children.length > 4) list.removeChild(list.lastElementChild);
  }

  function sendNote() {
    var from = $("node-from").value;
    var to = $("node-to").value;
    var note = $("note-text").value.trim();
    if (!note) {
      $("note-status").textContent = "Write a sample note first.";
      return;
    }
    if (from === to) {
      $("note-status").textContent = "Choose two different places.";
      return;
    }
    if (hub) {
      $("note-status").textContent = "In the hub sketch, the note waits on the hub instead of arriving directly.";
      addLog($("note-log"), from + " → hub (waiting): " + note);
      return;
    }
    $("note-status").textContent = "Sample note shown on both places. This is not a live delivery.";
    addLog($("note-log"), from + " → " + to + " on a private mesh: " + note);
    paintDiagram();
  }

  function paintTeam() {
    var list = $("team-track");
    list.replaceChildren();
    teamSteps.forEach(function (step, index) {
      var li = document.createElement("li");
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = String(index + 1) + ". " + step.title;
      if (index === teamIndex) button.setAttribute("aria-current", "step");
      button.addEventListener("click", function () {
        teamIndex = index;
        teamPlaying = false;
        clearTimer("team");
        paintTeam();
        paintTeamButton();
      });
      li.appendChild(button);
      list.appendChild(li);
    });
    $("team-detail").textContent = teamSteps[teamIndex].detail;
  }

  function paintTeamButton() {
    $("team-play").textContent = teamPlaying ? "Pause the steps" : "Play the steps";
  }

  function paintPollButton() {
    $("poll-run").textContent = timers.poll ? "Stop the sketch" : "Run the sketch";
  }

  function advanceTeam() {
    teamIndex = (teamIndex + 1) % teamSteps.length;
    paintTeam();
  }

  function paintLink() {
    $("link-state").textContent = linked
      ? "The path is open. A note written on one side appears on the other."
      : "The path is quiet. New notes stay where they were written until the path opens.";
    setPressed($("path-toggle"), !linked);
    $("path-toggle").textContent = linked ? "Quiet the path" : "Open the path again";
  }

  var groveNotes = [];
  var domeNotes = [];
  var LOG_CAP = 4;

  function trimNotes(bucket) {
    var kept = [];
    var spare = LOG_CAP;
    bucket.forEach(function (entry) {
      if (entry.hold) kept.push(entry);
      else if (spare > 0) {
        spare -= 1;
        kept.push(entry);
      }
    });
    bucket.length = 0;
    kept.forEach(function (entry) { bucket.push(entry); });
  }

  function renderNotes(list, bucket) {
    list.replaceChildren();
    bucket.forEach(function (entry) {
      var li = document.createElement("li");
      li.textContent = entry.text;
      list.appendChild(li);
    });
  }

  function paintPlaces() {
    renderNotes($("log-home"), groveNotes);
    renderNotes($("log-field"), domeNotes);
  }

  function writeSide(origin) {
    var body = origin === "home" ? "A grove note, written locally." : "A dome note, written locally.";
    if (linked) {
      groveNotes.unshift({ text: "Both places: " + body, hold: false });
      domeNotes.unshift({ text: "Both places: " + body, hold: false });
    } else if (origin === "home") {
      groveNotes.unshift({ text: "Waiting at the grove: " + body, hold: true, side: "grove", body: body });
    } else {
      domeNotes.unshift({ text: "Waiting at the dome: " + body, hold: true, side: "dome", body: body });
    }
    trimNotes(groveNotes);
    trimNotes(domeNotes);
    paintPlaces();
  }

  function catchUp() {
    var waitingGrove = groveNotes.filter(function (entry) { return entry.hold && entry.side === "grove"; });
    var waitingDome = domeNotes.filter(function (entry) { return entry.hold && entry.side === "dome"; });
    function settle(entry) {
      if (!entry.hold || entry.side === "synced") return;
      entry.text = "Now on both sides: " + entry.body;
      entry.side = "synced";
    }
    groveNotes.forEach(settle);
    domeNotes.forEach(settle);
    waitingDome.forEach(function (entry) {
      groveNotes.unshift({ text: "Caught up: " + entry.body, hold: true, side: "synced", body: entry.body });
    });
    waitingGrove.forEach(function (entry) {
      domeNotes.unshift({ text: "Caught up: " + entry.body, hold: true, side: "synced", body: entry.body });
    });
    trimNotes(groveNotes);
    trimNotes(domeNotes);
    groveNotes.forEach(function (entry) { entry.hold = false; });
    domeNotes.forEach(function (entry) { entry.hold = false; });
    paintPlaces();
  }

  function bind() {
    wireTabs(".tabs", ".tab", function (button) { showView(button.dataset.view, false); });
    wireTabs(".scene-tabs", ".scene-tab", function (button) { showScene(button.dataset.scene, false); });

    $("watch-play").addEventListener("click", function () {
      if (watch.playing) playWatch(false);
      else {
        if (watch.elapsed >= watch.duration) watch.elapsed = 0;
        playWatch(true);
      }
    });
    $("watch-skip").addEventListener("click", function () {
      playWatch(false);
      showView("explore", false);
      showScene("connect", true);
    });
    $("watch-speed").addEventListener("change", function () {
      watch.speed = Number($("watch-speed").value) || 1;
    });
    $("watch-voice").addEventListener("click", function () {
      watch.voice = !watch.voice;
      setPressed($("watch-voice"), watch.voice);
      $("watch-voice").textContent = watch.voice ? "Speech on" : "Speech off";
      if (!watch.voice) stopSpeech();
    });
    $("watch-scrub").addEventListener("input", function () {
      watch.elapsed = Number($("watch-scrub").value) || 0;
      lastCaption = captionAt(watch.elapsed).text;
      paintWatch();
    });

    $("node-from").addEventListener("change", paintDiagram);
    $("node-to").addEventListener("change", paintDiagram);
    $("send-note").addEventListener("click", sendNote);
    $("hub-toggle").addEventListener("click", function () {
      hub = !hub;
      setPressed($("hub-toggle"), hub);
      $("hub-toggle").textContent = hub ? "Show the direct path" : "Show a central hub";
      paintDiagram();
    });

    $("team-next").addEventListener("click", function () {
      teamPlaying = false;
      clearTimer("team");
      advanceTeam();
      paintTeamButton();
    });
    $("team-play").addEventListener("click", function () {
      teamPlaying = !teamPlaying;
      paintTeamButton();
      if (!teamPlaying) {
        clearTimer("team");
        return;
      }
      every("team", 2800, advanceTeam, function () { return sceneOpen("team") && teamPlaying; });
    });

    $("path-toggle").addEventListener("click", function () {
      var opening = !linked;
      linked = opening;
      paintLink();
      if (opening) catchUp();
    });
    $("write-home").addEventListener("click", function () { writeSide("home"); });
    $("write-field").addEventListener("click", function () { writeSide("field"); });

    $("poll-run").addEventListener("click", function () {
      if (timers.poll) {
        clearTimer("poll");
        paintPollButton();
        return;
      }
      every("poll", 450, function () {
        var checks = $("poll-count");
        var empty = $("poll-empty");
        checks.textContent = String(Number(checks.textContent) + 1);
        empty.textContent = checks.textContent;
      }, function () { return sceneOpen("wake"); });
      paintPollButton();
    });
    $("wake-once").addEventListener("click", function () {
      var count = $("wake-count");
      count.textContent = String(Number(count.textContent) + 1);
    });

    $("quiet-pictures").addEventListener("click", function () {
      var on = document.body.dataset.quiet !== "true";
      document.body.dataset.quiet = on ? "true" : "false";
      setPressed($("quiet-pictures"), on);
      try { localStorage.setItem("living-mesh-quiet", on ? "1" : "0"); } catch (err) { /* storage is optional */ }
      mountPictures();
    });
    $("calm-motion").addEventListener("click", function () {
      var on = document.body.dataset.calm !== "true";
      document.body.dataset.calm = on ? "true" : "false";
      setPressed($("calm-motion"), on);
      try { localStorage.setItem("living-mesh-calm", on ? "1" : "0"); } catch (err) { /* storage is optional */ }
    });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stopAmbient();
    });
  }

  function restore() {
    var quiet = false;
    var calm = false;
    try {
      quiet = localStorage.getItem("living-mesh-quiet") === "1";
      calm = localStorage.getItem("living-mesh-calm") === "1";
    } catch (err) { /* storage is optional */ }
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) calm = true;
    document.body.dataset.quiet = quiet ? "true" : "false";
    document.body.dataset.calm = calm ? "true" : "false";
    setPressed($("quiet-pictures"), quiet);
    setPressed($("calm-motion"), calm);
  }

  restore();
  bind();
  paintWatch();
  paintDiagram();
  paintTeam();
  paintLink();
  showView("watch", false);
  showScene("connect", false);
  mountPictures();
})();
