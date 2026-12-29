(() => {
  "use strict";

  // =========================================================================
  // 1. CANVAS & RENDERING DIMENSIONS
  // =========================================================================
  const LOGICAL_WIDTH = 960;
  const LOGICAL_HEIGHT = 640;

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  function initCanvasDimensions() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_WIDTH * dpr;
    canvas.height = LOGICAL_HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  initCanvasDimensions();
  window.addEventListener("resize", initCanvasDimensions);

  // =========================================================================
  // 2. GAME STATES
  // =========================================================================
  const GameState = Object.freeze({
    MENU: "MENU",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    LEVEL_CLEAR: "LEVEL_CLEAR",
    GAME_OVER: "GAME_OVER",
    VICTORY: "VICTORY",
  });

  // =========================================================================
  // 3. CUSTOM STATE VARIABLES
  // =========================================================================
  const state = {
    current: GameState.MENU,
    level: 1,
    maxLevels: 5,
    score: 0,
    combo: 1,
    timeElapsed: 0,

    // Autoclave chamber telemetry
    pressure: 25,       // 0 - 100 PSI
    temperature: 110,   // 80 - 220 °C
    stability: 100,     // 0 - 100 %
    ventCooldown: 0,    // seconds remaining
    ventMaxCooldown: 2.5,

    // Entities
    nodes: [],
    links: [],
    particles: [],
    selectedNodeIndex: -1,
    shakeTime: 0,
    shakeIntensity: 0,
  };

  // =========================================================================
  // 4. KEYBOARD & MOUSE INPUT
  // =========================================================================
  const input = {
    keys: new Set(),
    mouse: {
      x: LOGICAL_WIDTH / 2,
      y: LOGICAL_HEIGHT / 2,
      down: false,
      justPressed: false,
    },
    reticle: {
      x: LOGICAL_WIDTH / 2,
      y: LOGICAL_HEIGHT / 2,
      speed: 420,
    },
  };

  function getCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = LOGICAL_WIDTH / rect.width;
    const scaleY = LOGICAL_HEIGHT / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }

  canvas.addEventListener("mousemove", (e) => {
    const pos = getCanvasCoords(e.clientX, e.clientY);
    input.mouse.x = pos.x;
    input.mouse.y = pos.y;
    input.reticle.x = pos.x;
    input.reticle.y = pos.y;
  });

  canvas.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    const pos = getCanvasCoords(e.clientX, e.clientY);
    input.mouse.x = pos.x;
    input.mouse.y = pos.y;
    input.reticle.x = pos.x;
    input.reticle.y = pos.y;
    input.mouse.down = true;
    input.mouse.justPressed = true;
  });

  window.addEventListener("mouseup", () => {
    input.mouse.down = false;
  });

  window.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    input.keys.add(key);

    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
      e.preventDefault();
    }

    handleKeyPress(key);
  });

  window.addEventListener("keyup", (e) => {
    input.keys.delete(e.key.toLowerCase());
  });

  function handleKeyPress(key) {
    if (key === "enter") {
      if (state.current === GameState.MENU) {
        startNewGame();
      } else if (state.current === GameState.LEVEL_CLEAR) {
        nextLevel();
      } else if (
        state.current === GameState.GAME_OVER ||
        state.current === GameState.VICTORY
      ) {
        startNewGame();
      }
      return;
    }

    if (key === "p" || key === "escape") {
      if (state.current === GameState.PLAYING) {
        state.current = GameState.PAUSED;
      } else if (state.current === GameState.PAUSED) {
        state.current = GameState.PLAYING;
      }
      return;
    }

    if (key === "r" && state.current !== GameState.MENU) {
      startNewGame();
      return;
    }

    if (key === " " && state.current === GameState.PLAYING) {
      triggerEmergencyVent();
    }
  }

  // =========================================================================
  // 5. LEVEL & ENTITY SETUP
  // =========================================================================
  function startNewGame() {
    state.level = 1;
    state.score = 0;
    state.combo = 1;
    loadLevel(state.level);
    state.current = GameState.PLAYING;
  }

  function nextLevel() {
    state.level += 1;
    if (state.level > state.maxLevels) {
      state.current = GameState.VICTORY;
      return;
    }
    loadLevel(state.level);
    state.current = GameState.PLAYING;
  }

  function loadLevel(levelNum) {
    state.pressure = 20 + levelNum * 4;
    state.temperature = 115 + levelNum * 5;
    state.stability = 100;
    state.ventCooldown = 0;
    state.timeElapsed = 0;
    state.particles = [];
    state.nodes = [];
    state.links = [];
    state.selectedNodeIndex = -1;

    const nodeCount = 4 + levelNum;
    const centerX = LOGICAL_WIDTH / 2;
    const centerY = LOGICAL_HEIGHT / 2 + 20;
    const radius = 150 + Math.min(levelNum * 12, 48);

    for (let i = 0; i < nodeCount; i++) {
      const angle = (i / nodeCount) * Math.PI * 2 - Math.PI / 2;
      const x = centerX + Math.cos(angle) * radius;
      const y = centerY + Math.sin(angle) * radius;
      const initialHeat = 35 + ((i * 19 + levelNum * 13) % 45);

      state.nodes.push({
        id: i,
        x,
        y,
        radius: 28,
        heat: initialHeat,        // 0 - 100 (target < 35 to stabilize)
        heatRate: 5 + levelNum * 1.4,
        stabilized: false,
        pulse: Math.random() * Math.PI * 2,
      });
    }

    // Create puzzle links between adjacent nodes
    for (let i = 0; i < nodeCount; i++) {
      state.links.push([i, (i + 1) % nodeCount]);
      if (levelNum >= 3 && i % 2 === 0) {
        state.links.push([i, (i + 2) % nodeCount]);
      }
    }
  }

  // =========================================================================
  // 6. GAMEPLAY ACTIONS & PARTICLES
  // =========================================================================
  function spawnParticles(x, y, color, count = 14) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 140;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.4 + Math.random() * 0.45,
        maxLife: 0.85,
        size: 2 + Math.random() * 4,
        color,
      });
    }
  }

  function triggerEmergencyVent() {
    if (state.ventCooldown > 0) return;
    state.ventCooldown = state.ventMaxCooldown;
    state.pressure = Math.max(10, state.pressure - 24);
    state.temperature = Math.max(90, state.temperature - 18);
    state.shakeTime = 0.25;
    state.shakeIntensity = 5;

    for (const node of state.nodes) {
      node.heat = Math.max(0, node.heat - 14);
    }
    spawnParticles(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 + 20, "#66e3ff", 28);
  }

  function activateNode(index) {
    const node = state.nodes[index];
    if (!node) return;

    // Vent this node and transfer a small thermal ripple to linked neighbors
    node.heat = Math.max(0, node.heat - 42);
    state.pressure = Math.min(100, state.pressure + 4);
    state.score += 25 * state.combo;
    state.combo = Math.min(8, state.combo + 1);

    for (const [a, b] of state.links) {
      if (a === index || b === index) {
        const neighborIdx = a === index ? b : a;
        state.nodes[neighborIdx].heat = Math.min(
          100,
          state.nodes[neighborIdx].heat + 8
        );
      }
    }

    spawnParticles(node.x, node.y, "#00e5ff", 16);
  }

  // =========================================================================
  // 7. UPDATE LOOP
  // =========================================================================
  function update(dt) {
    // Update particles in all states for visual polish
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) {
        state.particles.splice(i, 1);
      }
    }

    if (state.shakeTime > 0) {
      state.shakeTime = Math.max(0, state.shakeTime - dt);
    }

    if (state.current !== GameState.PLAYING) {
      if (state.current === GameState.MENU && input.mouse.justPressed) {
        startNewGame();
      }
      input.mouse.justPressed = false;
      return;
    }

    state.timeElapsed += dt;
    if (state.ventCooldown > 0) {
      state.ventCooldown = Math.max(0, state.ventCooldown - dt);
    }

    // Keyboard reticle movement
    let moveX = 0;
    let moveY = 0;
    if (input.keys.has("a") || input.keys.has("arrowleft")) moveX -= 1;
    if (input.keys.has("d") || input.keys.has("arrowright")) moveX += 1;
    if (input.keys.has("w") || input.keys.has("arrowup")) moveY -= 1;
    if (input.keys.has("s") || input.keys.has("arrowdown")) moveY += 1;

    if (moveX !== 0 || moveY !== 0) {
      const len = Math.hypot(moveX, moveY);
      input.reticle.x += (moveX / len) * input.reticle.speed * dt;
      input.reticle.y += (moveY / len) * input.reticle.speed * dt;
      input.reticle.x = Math.max(20, Math.min(LOGICAL_WIDTH - 20, input.reticle.x));
      input.reticle.y = Math.max(20, Math.min(LOGICAL_HEIGHT - 20, input.reticle.y));
    }

    // Hover & click detection
    state.selectedNodeIndex = -1;
    for (let i = 0; i < state.nodes.length; i++) {
      const n = state.nodes[i];
      const dist = Math.hypot(input.reticle.x - n.x, input.reticle.y - n.y);
      if (dist <= n.radius + 8) {
        state.selectedNodeIndex = i;
        break;
      }
    }

    if (input.mouse.justPressed && state.selectedNodeIndex !== -1) {
      activateNode(state.selectedNodeIndex);
    }
    input.mouse.justPressed = false;

    // Update nodes & chamber telemetry
    let stabilizedCount = 0;
    let totalHeat = 0;

    for (const node of state.nodes) {
      node.pulse += dt * 3;
      node.heat = Math.min(100, node.heat + node.heatRate * dt);
      node.stabilized = node.heat <= 35;
      if (node.stabilized) stabilizedCount++;
      totalHeat += node.heat;
    }

    const avgHeat = totalHeat / state.nodes.length;
    state.temperature = 95 + avgHeat * 1.15;
    state.pressure = Math.min(100, state.pressure + (avgHeat * 0.06 - 1.2) * dt);
    state.pressure = Math.max(0, state.pressure);

    if (state.pressure > 85 || state.temperature > 195) {
      state.stability = Math.max(0, state.stability - 18 * dt);
    } else {
      state.stability = Math.min(100, state.stability + 6 * dt);
    }

    if (state.stability <= 0) {
      state.current = GameState.GAME_OVER;
      return;
    }

    if (stabilizedCount === state.nodes.length) {
      state.score += Math.round(250 * state.level + state.stability * 2);
      state.current = GameState.LEVEL_CLEAR;
    }
  }

  // =========================================================================
  // 8. RENDERING SYSTEM
  // =========================================================================
  function render() {
    ctx.save();

    if (state.shakeTime > 0) {
      const dx = (Math.random() - 0.5) * state.shakeIntensity * 2;
      const dy = (Math.random() - 0.5) * state.shakeIntensity * 2;
      ctx.translate(dx, dy);
    }

    // Background
    ctx.fillStyle = "#0b1118";
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    drawBackgroundGrid();
    drawChamber();
    drawLinks();
    drawNodes();
    drawParticles();
    drawHUD();
    drawReticle();
    drawStateOverlay();

    ctx.restore();
  }

  function drawBackgroundGrid() {
    ctx.strokeStyle = "rgba(42, 74, 102, 0.22)";
    ctx.lineWidth = 1;
    const step = 40;

    for (let x = 0; x <= LOGICAL_WIDTH; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, LOGICAL_HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= LOGICAL_HEIGHT; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_WIDTH, y);
      ctx.stroke();
    }
  }

  function drawChamber() {
    const cx = LOGICAL_WIDTH / 2;
    const cy = LOGICAL_HEIGHT / 2 + 20;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 230, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(14, 24, 36, 0.85)";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = state.pressure > 80 ? "#ff5252" : "#254866";
    ctx.stroke();
    ctx.restore();
  }

  function drawLinks() {
    ctx.lineWidth = 3;
    for (const [a, b] of state.links) {
      const na = state.nodes[a];
      const nb = state.nodes[b];
      if (!na || !nb) continue;

      ctx.strokeStyle =
        na.stabilized && nb.stabilized
          ? "rgba(0, 230, 180, 0.45)"
          : "rgba(90, 140, 180, 0.35)";
      ctx.beginPath();
      ctx.moveTo(na.x, na.y);
      ctx.lineTo(nb.x, nb.y);
      ctx.stroke();
    }
  }

  function drawNodes() {
    for (let i = 0; i < state.nodes.length; i++) {
      const n = state.nodes[i];
      const isHovered = i === state.selectedNodeIndex;
      const heatRatio = n.heat / 100;

      const color = n.stabilized
        ? "#00e6b8"
        : heatRatio > 0.75
        ? "#ff4d6d"
        : "#ffb703";

      ctx.save();
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.radius + (isHovered ? 4 : 0), 0, Math.PI * 2);
      ctx.fillStyle = "#101c28";
      ctx.fill();
      ctx.lineWidth = isHovered ? 4 : 3;
      ctx.strokeStyle = color;
      ctx.stroke();

      // Inner heat fill
      ctx.beginPath();
      ctx.arc(n.x, n.y, Math.max(4, (n.radius - 6) * heatRatio), 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.75;
      ctx.fill();
      ctx.globalAlpha = 1;

      // Heat percentage label
      ctx.fillStyle = "#e6f1ff";
      ctx.font = "bold 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${Math.round(n.heat)}%`, n.x, n.y);
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of state.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawHUD() {
    // Top bar
    ctx.fillStyle = "rgba(10, 17, 26, 0.88)";
    ctx.fillRect(0, 0, LOGICAL_WIDTH, 56);
    ctx.strokeStyle = "#1f344a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 56);
    ctx.lineTo(LOGICAL_WIDTH, 56);
    ctx.stroke();

    ctx.fillStyle = "#9ec5e6";
    ctx.font = "bold 15px Segoe UI, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`HALCYON AUTOCLAVE`, 20, 28);

    ctx.fillStyle = "#e6f1ff";
    ctx.font = "14px Segoe UI, sans-serif";
    ctx.fillText(`CYCLE ${state.level}/${state.maxLevels}`, 210, 28);
    ctx.fillText(`SCORE ${state.score}`, 320, 28);
    ctx.fillText(`PRESSURE ${Math.round(state.pressure)} PSI`, 440, 28);
    ctx.fillText(`TEMP ${Math.round(state.temperature)}°C`, 595, 28);
    ctx.fillText(`STABILITY ${Math.round(state.stability)}%`, 725, 28);

    // Bottom vent bar hint
    ctx.fillStyle = "#6c8ba8";
    ctx.font = "12px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    const ventText =
      state.ventCooldown > 0
        ? `VENT COOLDOWN: ${state.ventCooldown.toFixed(1)}s`
        : "SPACE: EMERGENCY VENT  |  CLICK: COOL NODE  |  P: PAUSE  |  R: RESTART";
    ctx.fillText(ventText, LOGICAL_WIDTH / 2, LOGICAL_HEIGHT - 16);
  }

  function drawReticle() {
    if (state.current !== GameState.PLAYING) return;
    const { x, y } = input.reticle;
    ctx.save();
    ctx.strokeStyle = "#00e5ff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawStateOverlay() {
    if (state.current === GameState.PLAYING) return;

    ctx.fillStyle = "rgba(6, 10, 16, 0.78)";
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    let title = "";
    let subtitle = "";

    switch (state.current) {
      case GameState.MENU:
        title = "HALCYON AUTOCLAVE";
        subtitle = "Click or press ENTER to initiate sterilization cycle";
        break;
      case GameState.PAUSED:
        title = "CYCLE PAUSED";
        subtitle = "Press P or ESC to resume";
        break;
      case GameState.LEVEL_CLEAR:
        title = `CYCLE ${state.level} STABILIZED`;
        subtitle = "Press ENTER for next cycle";
        break;
      case GameState.GAME_OVER:
        title = "CONTAINMENT BREACH";
        subtitle = `Final Score: ${state.score} — Press ENTER or R to retry`;
        break;
      case GameState.VICTORY:
        title = "AUTOCLAVE MASTERED";
        subtitle = `All cycles stabilized! Final Score: ${state.score} — Press ENTER to replay`;
        break;
    }

    ctx.fillStyle = "#e6f1ff";
    ctx.font = "bold 40px Segoe UI, sans-serif";
    ctx.fillText(title, LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 - 24);

    ctx.fillStyle = "#7dd3fc";
    ctx.font = "18px Segoe UI, sans-serif";
    ctx.fillText(subtitle, LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 + 26);
  }

  // =========================================================================
  // 9. MAIN GAME LOOP
  // =========================================================================
  let lastTime = performance.now();

  function gameLoop(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    update(dt);
    render();

    requestAnimationFrame(gameLoop);
  }

  requestAnimationFrame(gameLoop);
})();
