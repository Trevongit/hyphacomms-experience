(function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";
  var timers = Object.create(null);
  var watch = { elapsed: 0, duration: 68, playing: false, speed: 1, voice: false };
  var linked = true;
  var teamIndex = 0;
  var teamPlaying = false;
  var scene = "connect";
  var seenTogether = false;
  var converging = false;
  var convergeLeft = [];
  var noteSerial = 1;
  var PRESET = "The morning note is ready.";
  var groveNotes = [];
  var domeNotes = [];
  var LOG_CAP = 4;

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
    if (converging || convergeLeft.length) finishConverge();
    clearTimer("watch");
    clearTimer("team");
    clearTimer("poll");
    clearTimer("converge");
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
        if (name === "converge") finishConverge();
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
      if (converging || convergeLeft.length) finishConverge();
      teamPlaying = false;
      clearTimer("team");
      clearTimer("poll");
      clearTimer("converge");
      paintTeamButton();
    }
    mountPictures();
    if (focusIt) focusPanel($("view-" + name));
  }

  function artFor(name) {
    if (name === "team") return "art/workshop.webp";
    if (name === "investigate") return "art/bridge.webp";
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
    if (name !== "connect" && (converging || convergeLeft.length)) finishConverge();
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

  var STORIES = [
    "Grove and Dome are two independent places, joined by a private mesh.",
    "The note is on both sides. Each place keeps its own copy.",
    "The path is quiet. The places are still here.",
    "Each side kept writing. Those notes have not met yet.",
    "The path is open again, and both sides match."
  ];

  function sampleMark(text) {
    var n = 2166136261;
    var i;
    for (i = 0; i < text.length; i += 1) {
      n ^= text.charCodeAt(i);
      n = Math.imul(n, 16777619) >>> 0;
    }
    return "sim-" + n.toString(16).padStart(8, "0").slice(0, 6);
  }

  function typedNote() {
    return $("note-text").value.replace(/\s+/g, " ").trim().slice(0, 160);
  }

  function setStatus(text) {
    $("note-status").textContent = text;
  }

  function makeNote(body, extra) {
    var note = {
      id: noteSerial,
      body: body,
      mark: sampleMark(body),
      hold: false,
      side: "synced",
      kind: "shared",
      origin: "both"
    };
    noteSerial += 1;
    if (extra) Object.keys(extra).forEach(function (key) { note[key] = extra[key]; });
    return note;
  }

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

  function bodiesKey(bucket) {
    return bucket.map(function (entry) { return entry.body; }).join("\n");
  }

  function hasNotes() {
    return groveNotes.length + domeNotes.length > 0;
  }

  function hasWaiting() {
    return groveNotes.concat(domeNotes).some(function (entry) { return entry.kind === "waiting"; });
  }

  function beatIndex() {
    if (!linked && hasWaiting()) return 3;
    if (!linked) return 2;
    if (seenTogether && hasNotes()) return 4;
    if (hasNotes()) return 1;
    return 0;
  }

  function paintDiagram() {
    var host = $("link-diagram");
    var quiet = !linked;
    var label = converging
      ? "The path between Grove and Dome is coming back together"
      : quiet
        ? "The path between Grove and Dome is quiet"
        : "Grove and Dome joined by a private mesh path";
    host.replaceChildren();
    host.classList.toggle("is-converging", converging);
    host.setAttribute("aria-label", label);
    var svg = svgEl("svg", { viewBox: "0 0 640 112" });
    var title = svgEl("title", {});
    title.textContent = label;
    svg.appendChild(title);
    var pathAttrs = {
      class: "mesh",
      d: "M156 58 C250 24 390 96 484 58",
      fill: "none",
      stroke: quiet ? "#8a5a12" : "#1d6b45",
      "stroke-width": quiet ? "3" : "4",
      "stroke-linecap": "round"
    };
    if (quiet) pathAttrs["stroke-dasharray"] = "7 7";
    svg.appendChild(svgEl("path", pathAttrs));
    [["Grove", 112], ["Dome", 528]].forEach(function (place) {
      svg.appendChild(svgEl("circle", {
        cx: String(place[1]),
        cy: "58",
        r: "30",
        fill: "#fffaf1",
        stroke: quiet ? "#8a5a12" : "#1d6b45",
        "stroke-width": "2"
      }));
      var text = svgEl("text", {
        x: String(place[1]),
        y: "63",
        "text-anchor": "middle",
        fill: "#14281f",
        "font-size": "15"
      });
      text.textContent = place[0];
      svg.appendChild(text);
    });
    host.appendChild(svg);
  }

  function renderNotes(list, bucket) {
    list.replaceChildren();
    bucket.forEach(function (entry) {
      var li = document.createElement("li");
      var body = document.createElement("p");
      var meta = document.createElement("p");
      body.className = "note-body";
      body.textContent = entry.body;
      meta.className = "note-meta";
      meta.textContent = (entry.kind === "waiting" ? "Only here" : "Both sides") + " · " + entry.mark + " · illustrative simulation";
      li.appendChild(body);
      li.appendChild(meta);
      list.appendChild(li);
    });
  }

  function placePhrase(bucket, other) {
    var waiting = bucket.filter(function (entry) { return entry.kind === "waiting"; }).length;
    if (converging) return "Coming back together";
    if (waiting === 1) return "One note is only here";
    if (waiting > 1) return String(waiting) + " notes are only here";
    if (!linked && bodiesKey(bucket) !== bodiesKey(other)) return "Different from the other side";
    if (linked && bucket.length && bodiesKey(bucket) === bodiesKey(other)) return "Same as the other side";
    if (!linked) return "Here, while the path is quiet";
    if (!bucket.length) return "Ready for a note";
    return "Sharing the open path";
  }

  function paintPathway() {
    var mood = "";
    var same = bodiesKey(groveNotes) === bodiesKey(domeNotes);
    if (converging) mood = "is-meeting";
    else if (!linked && !same) mood = "is-apart";
    else if (linked && hasNotes() && same) mood = "is-together";
    else if (!linked) mood = "is-quiet";
    ["place-grove", "place-dome"].forEach(function (id) {
      var place = $(id);
      place.classList.remove("is-apart", "is-together", "is-quiet", "is-meeting");
      if (mood) place.classList.add(mood);
    });
    $("grove-state").textContent = placePhrase(groveNotes, domeNotes);
    $("dome-state").textContent = placePhrase(domeNotes, groveNotes);
    renderNotes($("log-home"), groveNotes);
    renderNotes($("log-field"), domeNotes);
    var beats = $("path-beats").children;
    var index = beatIndex();
    Array.prototype.forEach.call(beats, function (item, itemIndex) {
      if (itemIndex === index) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
    });
    $("path-story").textContent = STORIES[index];
    var quiet = !linked;
    var waitingGrove = groveNotes.some(function (entry) { return entry.kind === "waiting"; });
    var waitingDome = domeNotes.some(function (entry) { return entry.kind === "waiting"; });
    var typed = typedNote();
    $("send-preset").classList.toggle("is-next", linked && !hasNotes() && !converging);
    $("send-note").classList.toggle("is-next", linked && typed !== "" && typed !== PRESET && !converging);
    $("write-home").classList.toggle("is-next", quiet && !waitingGrove && !converging);
    $("write-field").classList.toggle("is-next", quiet && !waitingDome && !converging);
    $("path-toggle").classList.toggle("is-next", !converging && ((linked && hasNotes()) || (quiet && (waitingGrove || waitingDome))));
    setPressed($("path-toggle"), quiet);
    $("path-toggle").textContent = linked ? "Quiet the path" : "Open the path again";
    paintDiagram();
  }

  function share(body) {
    if (converging || convergeLeft.length) finishConverge();
    seenTogether = false;
    var note = makeNote(body, { origin: "both" });
    var copy = makeNote(body, { id: note.id, origin: "both" });
    groveNotes.unshift(note);
    domeNotes.unshift(copy);
    trimNotes(groveNotes);
    trimNotes(domeNotes);
    paintPathway();
    setStatus("Shown on both places. Sample mark " + note.mark + " · illustrative simulation, not a live delivery.");
  }

  function keepLocal(origin, body) {
    if (linked) {
      share(body);
      return;
    }
    var bucket = origin === "grove" ? groveNotes : domeNotes;
    bucket.unshift(makeNote(body, { hold: true, side: origin, kind: "waiting", origin: origin }));
    trimNotes(groveNotes);
    trimNotes(domeNotes);
    paintPathway();
    setStatus("Kept at the " + (origin === "grove" ? "grove" : "dome") + ". The other place does not have it yet. Illustrative simulation.");
  }

  function localBody(origin) {
    var typed = typedNote();
    if (typed && typed !== PRESET) return typed;
    return origin === "grove" ? "A lantern left at the grove." : "A bell note at the dome.";
  }

  function sendCurrent() {
    var body = typedNote();
    if (!body) {
      setStatus("Write a short note first.");
      return;
    }
    if (linked) share(body);
    else keepLocal("grove", body);
  }

  function applyOne(pending) {
    var home = pending.origin === "grove" ? groveNotes : domeNotes;
    var other = pending.origin === "grove" ? domeNotes : groveNotes;
    var already = other.some(function (item) { return item.id === pending.id; });
    home.forEach(function (item) {
      if (item.id !== pending.id) return;
      item.kind = "shared";
      item.side = "synced";
      item.hold = true;
    });
    if (!already) {
      other.unshift({
        id: pending.id,
        body: pending.body,
        mark: pending.mark,
        hold: true,
        side: "synced",
        kind: "shared",
        origin: pending.origin
      });
    }
    trimNotes(groveNotes);
    trimNotes(domeNotes);
  }

  function mirrorBoth() {
    var byId = Object.create(null);
    var ids = [];
    function take(entry) {
      if (byId[entry.id]) return;
      byId[entry.id] = entry;
      ids.push(entry.id);
    }
    groveNotes.forEach(take);
    domeNotes.forEach(take);
    ids.sort(function (a, b) { return b - a; });
    function copy(entry) {
      return {
        id: entry.id,
        body: entry.body,
        mark: entry.mark,
        hold: false,
        side: "synced",
        kind: "shared",
        origin: "both"
      };
    }
    groveNotes = ids.map(function (id) { return copy(byId[id]); });
    domeNotes = ids.map(function (id) { return copy(byId[id]); });
  }

  function finishConverge() {
    var left = convergeLeft;
    convergeLeft = [];
    var was = converging || left.length;
    converging = false;
    clearTimer("converge");
    if (!was) return;
    left.forEach(applyOne);
    mirrorBoth();
    seenTogether = true;
    paintPathway();
    setStatus("Both places match again. Illustrative simulation, not a live delivery.");
  }

  function tickConverge() {
    if (!convergeLeft.length) {
      finishConverge();
      return;
    }
    applyOne(convergeLeft.shift());
    if (!convergeLeft.length) finishConverge();
    else paintPathway();
  }

  function quietPath() {
    if (!linked) return;
    if (converging || convergeLeft.length) finishConverge();
    linked = false;
    seenTogether = false;
    paintPathway();
    setStatus("The path is quiet. Notes you write now stay on their own side.");
  }

  function openPath() {
    if (linked || converging) return;
    linked = true;
    var waiting = [];
    groveNotes.forEach(function (entry) {
      if (entry.hold && entry.side === "grove") waiting.push(entry);
    });
    domeNotes.forEach(function (entry) {
      if (entry.hold && entry.side === "dome") waiting.push(entry);
    });
    if (!waiting.length) {
      seenTogether = hasNotes();
      paintPathway();
      setStatus(hasNotes()
        ? "The path is open. Both places already match. Illustrative simulation, not a live delivery."
        : "The path is open again. Illustrative simulation, not a live delivery.");
      return;
    }
    if (document.body.dataset.calm === "true" || document.hidden) {
      convergeLeft = waiting.slice();
      finishConverge();
      return;
    }
    convergeLeft = waiting.slice();
    converging = true;
    paintPathway();
    setStatus("Coming back together. Illustrative simulation, not a live delivery.");
    every("converge", 450, tickConverge, function () { return sceneOpen("connect") && converging; });
  }

  function resetPath() {
    convergeLeft = [];
    converging = false;
    clearTimer("converge");
    linked = true;
    seenTogether = false;
    groveNotes = [];
    domeNotes = [];
    $("note-text").value = PRESET;
    paintPathway();
    setStatus("A fresh start. Grove and Dome are connected. Illustrative simulation.");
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

    $("send-preset").addEventListener("click", function () {
      $("note-text").value = PRESET;
      sendCurrent();
    });
    $("send-note").addEventListener("click", sendCurrent);
    $("note-text").addEventListener("input", paintPathway);
    $("path-toggle").addEventListener("click", function () {
      if (linked) quietPath();
      else openPath();
    });
    $("write-home").addEventListener("click", function () { keepLocal("grove", localBody("grove")); });
    $("write-field").addEventListener("click", function () { keepLocal("dome", localBody("dome")); });
    $("path-reset").addEventListener("click", resetPath);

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
      if (on && (converging || convergeLeft.length)) finishConverge();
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
  paintTeam();
  paintPathway();
  showView("watch", false);
  showScene("connect", false);
  mountPictures();
})();
