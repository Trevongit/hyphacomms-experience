(function () {
  "use strict";

  var steps = [
    {
      title: "The living mesh",
      target: "mesh-stage",
      demo: "map",
      text: "Welcome. This little landscape is a living mesh: a person, a few helper entities, and the quiet pieces that carry a note between them. I will point, and each piece will show a small illustration. Nothing here connects to a live node."
    },
    {
      title: "A person",
      target: "mesh-human",
      demo: "human",
      text: "The person sets the goal and keeps the last word. Helpers can suggest and build, but the person decides what is worth attention."
    },
    {
      title: "Human and AI entities",
      target: "mesh-entities",
      demo: "react",
      text: "The helpers are characters with small reactions. Eyes mean seen. A thinking face means a longer answer is coming. A thumbs up means agreed. A spark means something delightful just landed. These reactions are illustrations."
    },
    {
      title: "Signed-event substrate",
      target: "mesh-event",
      demo: "event",
      text: "A note travels as a signed event: a small packet with a sample mark, so each side can tell which note it is. This mark is an illustrative simulation, not a live signature."
    },
    {
      title: "Private mesh relay",
      target: "mesh-relay",
      demo: "relay",
      text: "A private mesh can carry that packet from one place to another without a central hub. The crystal is the relay in this sketch. This page does not open a live path."
    },
    {
      title: "Zero-token reaction ear",
      target: "mesh-ear",
      demo: "ear",
      text: "A reaction ear can notice a small signal and answer with a glance, without waking a model. Idle stays quiet. That is the zero-token idea, shown here as an illustration."
    },
    {
      title: "Selective wake",
      target: "mesh-wake",
      demo: "wake",
      text: "Selective wake means only a meaningful event asks for attention. The dim light stays asleep. The warm light is the one event worth waking for. This is not a measurement."
    },
    {
      title: "Multi-vendor bridge",
      target: "mesh-bridge",
      demo: "bridge",
      text: "A bridge lets helpers from different makers hand one small piece of work across. The two lights meet on the bridge, then each returns to its own side. This handoff is an illustration."
    },
    {
      title: "Your turn",
      target: "mesh-stage",
      demo: "done",
      text: "That is the map. Close the tour and play the pathway yourself: send a note, quiet the path, and watch both sides meet again. Press T whenever you want this tour again."
    }
  ];

  var state = {
    active: false,
    index: 0,
    paused: false,
    voice: false,
    timers: [],
    speechGen: 0,
    snapView: "watch"
  };

  function $(id) { return document.getElementById(id); }

  function calm() {
    if (document.body.dataset.calm === "true") return true;
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function clearTourTimers() {
    state.timers.forEach(function (id) { clearTimeout(id); });
    state.timers = [];
  }

  function later(fn, ms) {
    var id = setTimeout(function () {
      state.timers = state.timers.filter(function (item) { return item !== id; });
      fn();
    }, ms);
    state.timers.push(id);
  }

  var activeUtterance = null;
  var speechBroken = false;

  function speechSupported() {
    return "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function" && !!window.speechSynthesis;
  }

  function stopVoice() {
    state.speechGen += 1;
    activeUtterance = null;
    try {
      // Cancelling while nothing is speaking can silently drop the next utterance on Android Chrome.
      if (speechSupported() && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
        window.speechSynthesis.cancel();
      }
    } catch (err) { /* speech is optional */ }
  }

  function voiceNote(message) {
    var note = $("tour-voice-note");
    if (!note) return;
    note.textContent = message || "";
    note.hidden = !message;
  }

  function voiceFailed(gen) {
    if (gen !== state.speechGen || !state.active) return;
    speechBroken = true;
    state.voice = false;
    state.speechGen += 1;
    activeUtterance = null;
    paint();
    voiceNote("Voice isn't available in this browser, so the tour continues with captions. For sound, open this page in Chrome.");
    if (!state.paused) scheduleAdvance();
  }

  function pickVoice() {
    if (!window.speechSynthesis) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    var english = voices.filter(function (voice) { return /^en([-_]|$)/i.test(voice.lang || ""); });
    var polished = english.filter(function (voice) {
      return /natural|neural|google|samantha|karen|daniel|moira|aria|jenny|sonia|libby/i.test(voice.name || "");
    });
    return polished[0] || english[0] || null;
  }

  function speakStep(step) {
    if (!state.voice || state.paused || !state.active) return;
    if (!speechSupported()) {
      voiceFailed(state.speechGen);
      return;
    }
    try {
      var gen = state.speechGen + 1;
      stopVoice();
      state.speechGen = gen;
      var utter = new SpeechSynthesisUtterance(step.text);
      utter.lang = "en";
      utter.rate = 0.98;
      var voice = pickVoice();
      if (voice) utter.voice = voice;
      var started = false;
      utter.onstart = function () { started = true; };
      utter.onend = function () {
        if (gen !== state.speechGen || !state.active || state.paused || !state.voice) return;
        activeUtterance = null;
        if (state.index < steps.length - 1) go(state.index + 1);
        else scheduleAdvance();
      };
      utter.onerror = function (event) {
        var reason = event && event.error;
        if (reason === "interrupted" || reason === "canceled") return;
        voiceFailed(gen);
      };
      // Keep a reference so Android Chrome does not garbage-collect the utterance mid-speech.
      activeUtterance = utter;
      window.speechSynthesis.speak(utter);
      // Some Android browsers and in-app WebViews never start and never raise an error.
      later(function () {
        if (gen !== state.speechGen || started || !state.voice) return;
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) return;
        voiceFailed(gen);
      }, 4000);
    } catch (err) {
      voiceFailed(state.speechGen);
    }
  }

  function scheduleAdvance() {
    if (!state.active || state.paused || state.voice) return;
    if (state.index >= steps.length - 1) return;
    var words = steps[state.index].text.split(/\s+/).length;
    var ms = Math.max(5200, Math.min(12000, words * 380));
    later(function () {
      if (!state.active || state.paused || state.voice) return;
      if (state.index < steps.length - 1) go(state.index + 1);
    }, ms);
  }

  function clearDemo() {
    var stage = $("mesh-stage");
    if (stage) stage.removeAttribute("data-demo");
    document.querySelectorAll(".mesh-actor, .mesh-entity").forEach(function (node) {
      node.classList.remove("is-lit");
    });
  }

  function runDemo(step) {
    clearDemo();
    var stage = $("mesh-stage");
    if (!stage) return;
    stage.setAttribute("data-demo", step.demo);
    var target = $(step.target);
    if (target) target.classList.add("is-lit");
    if (step.demo === "react" || step.demo === "ear" || step.demo === "bridge") {
      document.querySelectorAll("#mesh-entities .mesh-entity").forEach(function (node) {
        node.classList.add("is-lit");
      });
    }
  }

  function placeSpot() {
    var step = steps[state.index];
    var target = $(step.target);
    var spot = $("tour-spot");
    var pointer = $("tour-pointer");
    if (!target || !spot || !pointer) return;
    var rect = target.getBoundingClientRect();
    var pad = 10;
    spot.hidden = false;
    pointer.hidden = false;
    spot.style.left = Math.max(6, rect.left - pad) + "px";
    spot.style.top = Math.max(6, rect.top - pad) + "px";
    spot.style.width = Math.max(24, rect.width + pad * 2) + "px";
    spot.style.height = Math.max(24, rect.height + pad * 2) + "px";
    pointer.style.left = (rect.right - 8) + "px";
    pointer.style.top = (rect.top + 8) + "px";
  }

  function buildDots() {
    var host = $("tour-dots");
    host.replaceChildren();
    steps.forEach(function (step, index) {
      var dot = document.createElement("button");
      dot.type = "button";
      dot.className = "tour-dot";
      dot.setAttribute("aria-label", "Step " + (index + 1) + ": " + step.title);
      dot.addEventListener("click", function () { go(index); });
      host.appendChild(dot);
    });
  }

  function paint() {
    var step = steps[state.index];
    $("tour-title").textContent = step.title;
    $("tour-caption").textContent = step.text;
    $("tour-count").textContent = "Step " + (state.index + 1) + " of " + steps.length;
    $("tour-back").disabled = state.index === 0;
    $("tour-next").textContent = state.index === steps.length - 1 ? "Finish" : "Next";
    $("tour-play").textContent = state.paused ? "Play" : "Pause";
    $("tour-voice").textContent = state.voice ? "Voice on" : "Voice off";
    $("tour-voice").setAttribute("aria-pressed", state.voice ? "true" : "false");
    Array.prototype.forEach.call($("tour-dots").children, function (dot, index) {
      dot.classList.toggle("is-done", index < state.index);
      if (index === state.index) dot.setAttribute("aria-current", "step");
      else dot.removeAttribute("aria-current");
    });
  }

  function currentView() {
    var names = ["watch", "explore", "investigate"];
    for (var i = 0; i < names.length; i += 1) {
      var panel = $("view-" + names[i]);
      if (panel && !panel.hidden) return names[i];
    }
    return "watch";
  }

  function showWatch() {
    var tab = $("tab-watch");
    if (tab && currentView() !== "watch") tab.click();
  }

  function go(index) {
    if (!state.active) return;
    state.index = Math.max(0, Math.min(steps.length - 1, index));
    clearTourTimers();
    stopVoice();
    var step = steps[state.index];
    paint();
    runDemo(step);
    placeSpot();
    if (!state.paused) {
      speakStep(step);
      scheduleAdvance();
    }
  }

  function start() {
    if (state.active) return;
    state.snapView = currentView();
    showWatch();
    state.active = true;
    state.paused = false;
    state.index = 0;
    document.body.dataset.tour = "on";
    $("tour-hud").hidden = false;
    buildDots();
    go(0);
    $("tour-hud").focus();
  }

  function stop() {
    if (!state.active) return;
    state.active = false;
    state.paused = false;
    clearTourTimers();
    stopVoice();
    clearDemo();
    document.body.dataset.tour = "off";
    voiceNote("");
    $("tour-hud").hidden = true;
    $("tour-spot").hidden = true;
    $("tour-pointer").hidden = true;
    var tab = $("tab-" + state.snapView);
    if (tab && currentView() !== state.snapView) tab.click();
    $("tour-start").focus();
  }

  function togglePause() {
    if (!state.active) return;
    state.paused = !state.paused;
    clearTourTimers();
    stopVoice();
    paint();
    if (!state.paused) {
      runDemo(steps[state.index]);
      speakStep(steps[state.index]);
      scheduleAdvance();
    }
  }

  function toggleVoice() {
    if (!state.voice && speechBroken && !speechSupported()) {
      voiceNote("Voice isn't available in this browser, so the tour continues with captions. For sound, open this page in Chrome.");
      return;
    }
    state.voice = !state.voice;
    if (state.voice) speechBroken = false;
    voiceNote("");
    clearTourTimers();
    stopVoice();
    paint();
    // Called straight from the tap, so Android treats speaking as user-initiated.
    if (state.voice && state.active && !state.paused) speakStep(steps[state.index]);
    else if (!state.voice) scheduleAdvance();
  }

  function bind() {
    var startBtn = $("tour-start");
    if (!startBtn) return;
    $("tour-hud").tabIndex = -1;
    startBtn.addEventListener("click", start);
    $("tour-close").addEventListener("click", stop);
    $("tour-next").addEventListener("click", function () {
      if (state.index >= steps.length - 1) stop();
      else go(state.index + 1);
    });
    $("tour-back").addEventListener("click", function () { go(state.index - 1); });
    $("tour-play").addEventListener("click", togglePause);
    $("tour-voice").addEventListener("click", toggleVoice);
    document.addEventListener("keydown", function (event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      var tag = (event.target && event.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((event.key === "t" || event.key === "T") && !state.active) {
        event.preventDefault();
        start();
        return;
      }
      if (!state.active) return;
      if (event.key === "Escape") {
        event.preventDefault();
        stop();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        if (state.index < steps.length - 1) go(state.index + 1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        go(state.index - 1);
      }
    });
    window.addEventListener("resize", function () {
      if (state.active) placeSpot();
    });
    window.addEventListener("scroll", function () {
      if (state.active) placeSpot();
    }, { passive: true });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden || !state.active) return;
      state.paused = true;
      clearTourTimers();
      stopVoice();
      paint();
    });
  }

  bind();
})();
