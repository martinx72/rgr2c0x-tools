"use strict";

window.NESLiveDemo = (() => {
  const MAX_ROM_BYTES = 64 * 1024 * 1024;
  const SUPPORTED_MAPPERS = new Map([
    [0, "NROM"], [1, "MMC1"], [2, "UxROM"], [3, "CNROM"], [4, "MMC3"],
    [5, "MMC5"], [7, "AxROM"], [9, "MMC2"], [11, "Color Dreams"],
    [34, "BNROM"], [38, "PCI556"], [66, "GxROM"], [71, "Camerica"],
    [79, "NINA-03/NINA-06"], [94, "UN1ROM"], [118, "TxSROM"],
    [119, "TQROM"], [140, "Jaleco JF-11/JF-14"],
    [180, "UNROM (Crazy Climber)"], [240, "Mapper 240"],
    [241, "BxROM (Mapper 241)"]
  ]);
  const BUTTON_CODES = {
    UP: "BUTTON_UP",
    DOWN: "BUTTON_DOWN",
    LEFT: "BUTTON_LEFT",
    RIGHT: "BUTTON_RIGHT",
    A: "BUTTON_A",
    B: "BUTTON_B",
    SELECT: "BUTTON_SELECT",
    START: "BUTTON_START"
  };
  const KEYBOARD_MAP = {
    ArrowUp: "UP",
    ArrowDown: "DOWN",
    ArrowLeft: "LEFT",
    ArrowRight: "RIGHT",
    KeyX: "A",
    KeyZ: "B",
    ShiftLeft: "SELECT",
    ShiftRight: "SELECT",
    Enter: "START"
  };

  let browser = null;
  let currentRom = null;
  let currentInfo = null;
  let getPalette = () => [];
  let active = false;
  let running = false;
  let manuallyPaused = false;
  let audioMuted = false;
  let audioBlocked = false;
  let audioUnavailable = false;
  let audioResumePromise = null;
  let dragDepth = 0;
  let stateMessage = { key: "live.waiting", parameters: {}, kind: "idle" };
  const heldKeys = new Map();
  const $ = id => document.getElementById(id);
  const tr = (key, parameters) => I18N.t(key, parameters);

  function setState(key, parameters = {}, kind = "idle") {
    stateMessage = { key, parameters, kind };
    $("nes-demo-state").className = `nes-state ${kind}`;
    $("nes-demo-state-text").textContent = tr(key, parameters);
  }

  function setPauseLabel() {
    const button = $("nes-demo-pause");
    button.textContent = tr(manuallyPaused ? "live.resume" : "live.pause");
    button.setAttribute("aria-pressed", manuallyPaused ? "true" : "false");
  }

  function audioContext() {
    return browser?._speakers?.audioCtx || null;
  }

  function updateAudioControl() {
    const button = $("nes-demo-audio");
    const context = audioContext();
    const enabled = context?.state === "running" && Boolean(browser?._speakers?.node);
    const key = audioUnavailable ? "live.audioUnavailable" :
      audioMuted && browser ? "live.audioMuted" :
        enabled ? "live.audioOn" : audioBlocked ? "live.audioBlocked" : "live.enableAudio";
    button.textContent = tr(key);
    button.disabled = !browser || audioUnavailable;
    button.classList.toggle("audio-on", enabled);
    button.classList.toggle("audio-muted", audioMuted && Boolean(browser));
    button.classList.toggle("audio-blocked", audioBlocked && !enabled);
    button.setAttribute("aria-pressed", enabled ? "true" : "false");
  }

  function resumeAudio(reportBlocked = true) {
    if (audioResumePromise) return audioResumePromise;
    audioResumePromise = resumeAudioOnce(reportBlocked).finally(() => {
      audioResumePromise = null;
    });
    return audioResumePromise;
  }

  async function resumeAudioOnce(reportBlocked) {
    if (!browser || !active) return false;
    if (audioMuted) {
      updateAudioControl();
      return false;
    }
    const context = audioContext();
    const speakers = browser?._speakers;
    if (!context || context.state === "closed") {
      if (reportBlocked) audioBlocked = true;
      updateAudioControl();
      return false;
    }
    if (!context.audioWorklet) {
      audioUnavailable = true;
      updateAudioControl();
      return false;
    }
    try {
      if (context.state !== "running") await context.resume();
    } catch (error) {
      console.error("Unable to resume Web Audio", error);
    }
    if (context.state === "running" && !speakers.node) {
      for (let attempt = 0; attempt < 20 && !speakers.node; attempt++)
        await new Promise(resolve => setTimeout(resolve, 25));
    }
    audioUnavailable = context.state === "running" && !speakers.node;
    audioBlocked = !audioUnavailable && context.state !== "running";
    updateAudioControl();
    return !audioBlocked;
  }

  function handleAudioGesture() {
    if (!audioMuted && active && browser && audioContext()?.state === "suspended") void resumeAudio(false);
  }

  async function toggleAudio() {
    if (!browser || audioUnavailable) return;
    const context = audioContext();
    const enabled = context?.state === "running" && Boolean(browser?._speakers?.node);
    if (enabled && !audioMuted) {
      audioMuted = true;
      audioBlocked = false;
      try {
        await context.suspend();
      } catch (error) {
        console.error("Unable to suspend Web Audio", error);
      }
      updateAudioControl();
      return;
    }
    audioMuted = false;
    await resumeAudio(true);
  }

  function refreshLanguage() {
    setState(stateMessage.key, stateMessage.parameters, stateMessage.kind);
    setPauseLabel();
    updateAudioControl();
    if (currentInfo) showRomInfo(currentInfo);
  }

  function nes2RomBytes(lsb, msb, bankBytes) {
    if (msb !== 0x0f) return ((msb << 8) | lsb) * bankBytes;
    const exponent = lsb >> 2;
    const multiplier = ((lsb & 0x03) << 1) + 1;
    const bytes = (2 ** exponent) * multiplier;
    return Number.isSafeInteger(bytes) ? bytes : Infinity;
  }

  function validateRom(data, name) {
    if (!/\.nes$/i.test(name || "")) throw new Error(tr("live.errorExtension"));
    if (data.length > MAX_ROM_BYTES)
      throw new Error(tr("live.errorTooLarge", { bytes: I18N.formatNumber(data.length) }));
    if (data.length < 16 || data[0] !== 0x4e || data[1] !== 0x45 || data[2] !== 0x53 || data[3] !== 0x1a)
      throw new Error(tr("live.errorHeader"));

    const nes2 = (data[7] & 0x0c) === 0x08;
    let mapper = (data[6] >> 4) | (data[7] & 0xf0);
    if (nes2) mapper |= (data[8] & 0x0f) << 8;
    if (!nes2 && data.slice(8, 16).some(byte => byte !== 0)) mapper &= 0x0f;
    if (!SUPPORTED_MAPPERS.has(mapper)) throw new Error(tr("live.errorMapper", { mapper }));

    const submapper = nes2 ? (data[8] >> 4) & 0x0f : 0;
    const prgBytes = nes2
      ? nes2RomBytes(data[4], data[9] & 0x0f, 16384)
      : data[4] * 16384;
    const chrBytes = nes2
      ? nes2RomBytes(data[5], data[9] >> 4, 8192)
      : data[5] * 8192;
    if (!prgBytes) throw new Error(tr("live.errorNoPrg"));

    const trainerBytes = (data[6] & 0x04) ? 512 : 0;
    const expectedBytes = 16 + trainerBytes + prgBytes + chrBytes;
    if (expectedBytes > MAX_ROM_BYTES || data.length < expectedBytes)
      throw new Error(tr("live.errorSize", {
        actual: I18N.formatNumber(data.length),
        expected: I18N.formatNumber(expectedBytes)
      }));

    return {
      name,
      format: nes2 ? "NES 2.0" : "iNES 1.0",
      board: `Mapper ${mapper} · ${SUPPORTED_MAPPERS.get(mapper)}${submapper ? ` · submapper ${submapper}` : ""}`,
      memory: `${I18N.formatNumber(prgBytes / 1024)} KiB PRG-ROM · ${chrBytes ? `${I18N.formatNumber(chrBytes / 1024)} KiB CHR-ROM` : "CHR-RAM"}`
    };
  }

  function packedRgb333(value) {
    const r = Math.round(((value >> 6) & 7) * 255 / 7);
    const g = Math.round(((value >> 3) & 7) * 255 / 7);
    const b = Math.round((value & 7) * 255 / 7);
    // JSNES copies these packed pixels into a little-endian Uint32Array whose
    // first three bytes are the canvas R, G and B channels, respectively.
    return (b << 16) | (g << 8) | r;
  }

  function syncPalette() {
    if (!browser) return;
    const words = getPalette();
    const ppu = browser.nes?.ppu;
    const table = ppu?.palTable;
    if (!table || words.length !== 512) return;

    for (let emphasis = 0; emphasis < 8; emphasis++) {
      if (!table.emphTable[emphasis] || table.emphTable[emphasis].length !== 64)
        table.emphTable[emphasis] = new Uint32Array(64);
      for (let color = 0; color < 64; color++)
        table.emphTable[emphasis][color] = packedRgb333(words[emphasis * 64 + color]);
    }

    table.currentEmph = -1;
    table.setEmphasis(ppu.f_color & 7);
    ppu.updatePalettes();
  }

  function removeBuiltInKeyboard(instance) {
    document.removeEventListener("keydown", instance.keyboard.handleKeyDown);
    document.removeEventListener("keyup", instance.keyboard.handleKeyUp);
    document.removeEventListener("keypress", instance.keyboard.handleKeyPress);
  }

  function showRomInfo(info) {
    $("nes-rom-name").textContent = info.name;
    $("nes-rom-format").textContent = info.format;
    $("nes-rom-board").textContent = info.board;
    $("nes-rom-memory").textContent = info.memory;
  }

  function updateControls() {
    const loaded = Boolean(browser);
    ["nes-demo-pause", "nes-demo-reset", "nes-demo-clear"].forEach(id => $(id).disabled = !loaded);
    document.querySelectorAll("[data-nes-button]").forEach(button => button.disabled = !loaded || manuallyPaused || !active);
    setPauseLabel();
    updateAudioControl();
  }

  function showFullNesFrame() {
    // JSNES defaults to a simulated TV overscan mask that blacks out eight
    // pixels/scanlines on every edge. The RGR2C0X preview is labelled 256x240,
    // so expose the complete PPU frame. PPUMASK left-edge clipping still works.
    if (browser?.nes?.ppu) browser.nes.ppu.clipToTvSize = false;
  }

  function startEmulation() {
    if (!browser || running || manuallyPaused || !active) return;
    browser.start();
    if (audioMuted) void audioContext()?.suspend();
    browser.fitInParent();
    running = true;
    audioBlocked = false;
    audioUnavailable = !audioContext()?.audioWorklet;
    setState("live.running", { name: currentInfo.name }, "ready");
    updateControls();
  }

  function stopEmulation(background = false) {
    if (browser && running) browser.stop();
    running = false;
    releaseAllButtons();
    if (browser) setState(background ? "live.backgroundPaused" : "live.paused", {}, "paused");
    updateControls();
  }

  function destroyBrowser() {
    releaseAllButtons();
    if (browser) browser.destroy();
    browser = null;
    running = false;
    audioBlocked = false;
    audioUnavailable = false;
    audioResumePromise = null;
    $("nes-screen").replaceChildren();
  }

  async function loadFile(file) {
    if (!file) return;
    let replacementStarted = false;
    try {
      setState("live.checking", { name: file.name }, "paused");
      const data = new Uint8Array(await file.arrayBuffer());
      const info = validateRom(data, file.name);

      replacementStarted = true;
      destroyBrowser();
      currentRom = null;
      currentInfo = null;
      $("nes-empty").hidden = true;
      $("nes-screen").hidden = false;
      browser = new jsnes.Browser({
        container: $("nes-screen"),
        onError: error => {
          console.error(error);
          running = false;
          setState("live.errorRuntime", { message: error.message }, "error");
          updateControls();
        }
      });
      removeBuiltInKeyboard(browser);
      browser.nes.loadROM(data);
      showFullNesFrame();
      currentRom = data;
      currentInfo = info;
      manuallyPaused = false;
      syncPalette();
      showRomInfo(info);
      updateControls();
      startEmulation();
    } catch (error) {
      console.error(error);
      if (replacementStarted) {
        destroyBrowser();
        currentRom = null;
        currentInfo = null;
        $("nes-screen").hidden = true;
        $("nes-empty").hidden = false;
        $("nes-rom-name").textContent = tr("live.none");
        ["nes-rom-format", "nes-rom-board", "nes-rom-memory"].forEach(id => $(id).textContent = "—");
        updateControls();
      }
      setState("live.rejected", { message: error.message }, "error");
    }
  }

  function clearRom() {
    destroyBrowser();
    currentRom = null;
    currentInfo = null;
    manuallyPaused = false;
    $("nes-screen").hidden = true;
    $("nes-empty").hidden = false;
    $("nes-rom-name").textContent = tr("live.none");
    ["nes-rom-format", "nes-rom-board", "nes-rom-memory"].forEach(id => $(id).textContent = "—");
    setState("live.waiting", {}, "idle");
    updateControls();
  }

  function powerCycle() {
    if (!browser || !currentRom) return;
    browser.nes.loadROM(currentRom);
    showFullNesFrame();
    syncPalette();
    setState("live.powerCycled", {}, manuallyPaused ? "paused" : "ready");
  }

  function togglePause() {
    if (!browser) return;
    manuallyPaused = !manuallyPaused;
    if (manuallyPaused) stopEmulation(false); else startEmulation();
    updateControls();
  }

  function buttonConstant(name) {
    return jsnes.Controller[BUTTON_CODES[name]];
  }

  function buttonDown(name) {
    if (!browser || manuallyPaused || !active) return;
    browser.nes.buttonDown(1, buttonConstant(name));
    document.querySelectorAll(`[data-nes-button="${name}"]`).forEach(button => {
      button.classList.add("pressed");
      button.setAttribute("aria-pressed", "true");
    });
  }

  function buttonUp(name) {
    if (browser) browser.nes.buttonUp(1, buttonConstant(name));
    document.querySelectorAll(`[data-nes-button="${name}"]`).forEach(button => {
      button.classList.remove("pressed");
      button.setAttribute("aria-pressed", "false");
    });
  }

  function releaseAllButtons() {
    heldKeys.forEach(name => buttonUp(name));
    heldKeys.clear();
    Object.keys(BUTTON_CODES).forEach(buttonUp);
  }

  function editableTarget(target) {
    return target instanceof HTMLInputElement || target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement || target.isContentEditable;
  }

  function handleKeyDown(event) {
    const name = KEYBOARD_MAP[event.code];
    if (!name || !active || !browser || manuallyPaused || editableTarget(event.target)) return;
    event.preventDefault();
    if (heldKeys.has(event.code)) return;
    heldKeys.set(event.code, name);
    buttonDown(name);
  }

  function handleKeyUp(event) {
    const name = heldKeys.get(event.code);
    if (!name) return;
    event.preventDefault();
    heldKeys.delete(event.code);
    buttonUp(name);
  }

  function setDragging(value) {
    $("nes-drop-zone").classList.toggle("dragging", value);
    $("nes-drag-overlay").hidden = !value;
  }

  function setActive(nextActive) {
    active = nextActive;
    if (!browser) {
      updateControls();
      return;
    }
    if (active && !manuallyPaused) startEmulation();
    else if (!active && running) stopEmulation(true);
    updateControls();
  }

  function setScale(scale) {
    const normalized = Number(scale) === 1 ? 1 : 2;
    const consoleElement = $("nes-drop-zone").closest(".live-console");
    const liveDemo = consoleElement.closest(".live-demo");
    liveDemo.style.setProperty("--nes-console-width", `${normalized * (256 + 67.8054 + 66.4216)}px`);
    consoleElement.style.setProperty("--nes-display-width", `${normalized * 256}px`);
    // Preserve the source image's asymmetric crop widths. Equal side columns
    // shift the upper/lower joins by several pixels after scaling.
    consoleElement.style.setProperty("--bvm-left-width", `${normalized * 67.8054}px`);
    consoleElement.style.setProperty("--bvm-right-width", `${normalized * 66.4216}px`);
    consoleElement.style.setProperty("--bvm-cap-height", `${normalized * 34}px`);
    if (browser && active) requestAnimationFrame(() => browser.fitInParent());
  }

  function init(options) {
    getPalette = options.getPalette;
    const input = $("nes-demo-input");
    const dropZone = $("nes-drop-zone");

    if (!window.jsnes?.Browser || !window.jsnes?.Controller) {
      setState("live.errorEngine", {}, "error");
      input.disabled = true;
      return;
    }

    $("nes-demo-scale").addEventListener("change", event => setScale(event.target.value));
    setScale($("nes-demo-scale").value);

    input.addEventListener("change", event => {
      loadFile(event.target.files[0]);
      event.target.value = "";
    });
    dropZone.addEventListener("click", () => {
      if (!browser) input.click();
    });
    dropZone.addEventListener("keydown", event => {
      if (browser || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      input.click();
    });
    dropZone.addEventListener("dragenter", event => {
      event.preventDefault();
      dragDepth++;
      setDragging(true);
    });
    dropZone.addEventListener("dragover", event => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    });
    dropZone.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) setDragging(false);
    });
    dropZone.addEventListener("drop", event => {
      event.preventDefault();
      dragDepth = 0;
      setDragging(false);
      if (event.dataTransfer.files.length !== 1) {
        setState("live.errorOneFile", {}, "error");
        return;
      }
      loadFile(event.dataTransfer.files[0]);
    });

    document.querySelectorAll("[data-nes-button]").forEach(button => {
      const name = button.dataset.nesButton;
      button.addEventListener("pointerdown", event => {
        if (button.disabled) return;
        button.setPointerCapture(event.pointerId);
        buttonDown(name);
        event.preventDefault();
      });
      const release = event => {
        buttonUp(name);
        if (button.hasPointerCapture?.(event.pointerId)) button.releasePointerCapture(event.pointerId);
      };
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", () => buttonUp(name));
      button.addEventListener("contextmenu", event => event.preventDefault());
    });

    $("nes-demo-pause").addEventListener("click", togglePause);
    $("nes-demo-audio").addEventListener("click", () => void toggleAudio());
    $("nes-demo-reset").addEventListener("click", powerCycle);
    $("nes-demo-clear").addEventListener("click", clearRom);
    window.addEventListener("pointerdown", handleAudioGesture, { capture: true });
    window.addEventListener("keydown", handleAudioGesture, { capture: true });
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", releaseAllButtons);
    window.addEventListener("resize", () => {
      if (browser && active) browser.fitInParent();
    });
    window.addEventListener("i18nchange", refreshLanguage);
    updateControls();
  }

  return { init, setActive, syncPalette };
})();
