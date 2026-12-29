(() => {
  const LOGICAL_WIDTH = 960;
  const LOGICAL_HEIGHT = 540;

  const canvas = document.getElementById("gameCanvas");
  const canvasFrame = document.getElementById("canvasFrame");
  const retryBtn = document.getElementById("retryBtn");
  const statusText = document.getElementById("statusText");
  const coordReadout = document.getElementById("coordReadout");
  const ctx = canvas.getContext("2d");

  const stageWrap = canvasFrame.parentElement;

  // --- Viewport fitting (G0401) ---
  function fitCanvasToWindow() {
    const padX = 24;
    const padY = 24;
    const availW = Math.max(240, stageWrap.clientWidth - padX);
    const availH = Math.max(135, stageWrap.clientHeight - padY);
    const scale = Math.min(availW / LOGICAL_WIDTH, availH / LOGICAL_HEIGHT);

    canvasFrame.style.width = `${Math.floor(LOGICAL_WIDTH * scale)}px`;
    canvasFrame.style.height = `${Math.floor(LOGICAL_HEIGHT * scale)}px`;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(LOGICAL_WIDTH * dpr);
    canvas.height = Math.round(LOGICAL_HEIGHT * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function toLogicalPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * LOGICAL_WIDTH;
    const y = ((clientY - rect.top) / rect.height) * LOGICAL_HEIGHT;
    return {
      x: Math.max(0, Math.min(LOGICAL_WIDTH, x)),
      y: Math.max(0, Math.min(LOGICAL_HEIGHT, y)),
    };
  }

  window.addEventListener("resize", fitCanvasToWindow);
  fitCanvasToWindow();

  // --- Level Data: Single-Screen Training Layout ---
  // Each interactive object defines position, shape, state ('idle' | 'selected' | 'completed'), and reset values.
  const platforms = [
    // Start ledge
    { x: 24, y: 392, w: 185, h: 148, label: "START" },
    // Small safe rest pillar between pendulum 1 and 2
    { x: 430, y: 420, w: 100, h: 120, label: "" },
    // Exit ledge
    { x: 750, y: 356, w: 186, h: 184, label: "EXIT" },
  ];

  // Usable high-contrast pendulums with explicit position, shape, state, and reset values
  const pendulums = [
    {
      id: 0,
      position: { x: 315, y: 78 },
      shape: { kind: "pendulum", length: 195, bobRadius: 15, maxRange: 170 },
      state: "idle", // 'idle' | 'selected' | 'completed'
      credited: false,
      reset: { angle: -0.45, angularVel: 0, state: "idle", credited: false },
      anchorX: 315,
      anchorY: 78,
      length: 195,
      angle: -0.45,
      angularVel: 0,
      maxRange: 170,
      bobRadius: 15,
      swayBase: 0.42,
      swaySpeed: 1.55,
      phase: 0,
    },
    {
      id: 1,
      position: { x: 615, y: 66 },
      shape: { kind: "pendulum", length: 205, bobRadius: 15, maxRange: 175 },
      state: "idle", // 'idle' | 'selected' | 'completed'
      credited: false,
      reset: { angle: 0.35, angularVel: 0, state: "idle", credited: false },
      anchorX: 615,
      anchorY: 66,
      length: 205,
      angle: 0.35,
      angularVel: 0,
      maxRange: 175,
      bobRadius: 15,
      swayBase: 0.46,
      swaySpeed: 1.42,
      phase: 1.8,
    },
  ];

  // Inactive future hazards (visually dimmed, non-lethal in training)
  const inactiveHazards = [
    { x: 560, y: 492, r: 22, label: "INACTIVE" },
    { x: 675, y: 492, r: 22, label: "INACTIVE" },
  ];

  const exitGate = {
    id: "exit",
    position: { x: 842, y: 292 },
    shape: { kind: "roundedRect", w: 58, h: 64 },
    state: "idle", // 'idle' | 'selected' | 'completed'
    reset: { state: "idle" },
    x: 842,
    y: 292,
    w: 58,
    h: 64,
  };

  // Subtle background dust motes
  const dustMotes = Array.from({ length: 28 }, (_, i) => ({
    x: (i * 137) % LOGICAL_WIDTH,
    y: (i * 73) % (LOGICAL_HEIGHT - 80),
    r: 1 + (i % 2) * 0.8,
    speed: 6 + (i % 5) * 2.5,
  }));

  // --- Player & Input State ---
  const player = {
    position: { x: 112, y: 374 },
    shape: { kind: "circle", r: 14 },
    state: "idle", // 'idle' | 'selected' | 'completed'
    reset: { x: 112, y: 374, vx: 0, vy: 0, attachedId: null, onGround: true, won: false, state: "idle" },
    x: 112,
    y: 374,
    vx: 0,
    vy: 0,
    r: 14,
    attachedId: null,
    onGround: true,
    won: false,
    trail: [],
  };

  const state = {
    time: 0,
    elapsedTime: 0,
    firstHintVisible: true,
    grabbing: false,
    objectiveSwings: 0,
    lastRelease: null, // { x, y, vx, vy, timer } for on-screen tangential release feedback
    pointer: { x: LOGICAL_WIDTH / 2, y: LOGICAL_HEIGHT / 2, active: false },
    keys: { left: false, right: false },
  };

  const GRAVITY = 880;
  const SWING_GRAVITY = 2.6;

  function captureSnapshot() {
    return {
      player: {
        x: player.x,
        y: player.y,
        vx: player.vx,
        vy: player.vy,
        attachedId: player.attachedId,
        onGround: player.onGround,
        won: player.won,
        state: player.state,
      },
      pendulums: pendulums.map((p) => ({
        id: p.id,
        angle: p.angle,
        angularVel: p.angularVel,
        state: p.state,
        credited: p.credited,
      })),
      exitGate: { state: exitGate.state },
      firstHintVisible: state.firstHintVisible,
      objectiveSwings: state.objectiveSwings,
      elapsedTime: state.elapsedTime,
    };
  }

  const openingSnapshot = JSON.stringify(captureSnapshot());

  function resetRun() {
    player.x = player.reset.x;
    player.y = player.reset.y;
    player.position.x = player.reset.x;
    player.position.y = player.reset.y;
    player.vx = player.reset.vx;
    player.vy = player.reset.vy;
    player.attachedId = player.reset.attachedId;
    player.onGround = player.reset.onGround;
    player.won = player.reset.won;
    player.state = player.reset.state;
    player.trail = [];

    exitGate.state = exitGate.reset.state;

    state.grabbing = false;
    state.firstHintVisible = true;
    state.objectiveSwings = 0;
    state.elapsedTime = 0;
    state.lastRelease = null;
    statusText.textContent = "Reach the glowing exit gate. No time limit.";

    pendulums.forEach((p) => {
      p.angle = p.reset.angle;
      p.angularVel = p.reset.angularVel;
      p.state = p.reset.state;
      p.credited = p.reset.credited;
    });

    const matchesOpening = JSON.stringify(captureSnapshot()) === openingSnapshot;
    if (!matchesOpening) {
      console.warn("Pendulum Escape: reset snapshot mismatch");
    }
    return matchesOpening;
  }

  // Exposed for quick console verification
  window.verifyReset = resetRun;

  retryBtn.addEventListener("click", resetRun);

  function getBobPos(p) {
    return {
      x: p.anchorX + Math.sin(p.angle) * p.length,
      y: p.anchorY + Math.cos(p.angle) * p.length,
    };
  }

  function findGrabbablePendulum() {
    let best = null;
    let bestDist = Infinity;
    for (const p of pendulums) {
      const bob = getBobPos(p);
      const d = Math.hypot(player.x - bob.x, player.y - bob.y);
      if (d <= p.maxRange && d < bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  function circleIntersectsRect(cx, cy, r, rect) {
    const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
    const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy <= r * r;
  }

  function tryGrab() {
    if (player.won || player.attachedId !== null) return;
    const p = findGrabbablePendulum();
    if (!p) {
      // Friendly small hop if on ground so first jump toward pendulum feels responsive
      if (player.onGround) {
        player.vy = -340;
        player.vx += 130;
        player.onGround = false;
      }
      return;
    }
    player.attachedId = p.id;
    player.onGround = false;
    player.state = "selected";
    p.state = "selected";
    const bob = getBobPos(p);
    // Transfer player momentum into pendulum angular velocity
    const tangentX = Math.cos(p.angle);
    const tangentY = -Math.sin(p.angle);
    const tangentialSpeed = player.vx * tangentX + player.vy * tangentY;
    p.angularVel = Math.max(-2.6, Math.min(2.6, tangentialSpeed / p.length + 0.35));
    player.x = bob.x;
    player.y = bob.y;
    player.position.x = bob.x;
    player.position.y = bob.y;

    // Remove the first interaction hint after a successful grab
    if (p.id === 0 && state.firstHintVisible) {
      state.firstHintVisible = false;
      statusText.textContent = "Nice! Release at the peak of the swing to glide toward the exit.";
    }
  }

  function releaseGrab() {
    if (player.attachedId === null) return;
    const p = pendulums[player.attachedId];
    p.state = "completed";
    if (!p.credited) {
      p.credited = true;
      state.objectiveSwings += 1;
    }
    player.state = "idle";
    const tangentX = Math.cos(p.angle);
    const tangentY = -Math.sin(p.angle);
    const tangentialSpeed = p.angularVel * p.length;
    // Release with true tangential velocity (slight upward arc assist for forgiving exit landing)
    player.vx = tangentX * tangentialSpeed * 1.15;
    player.vy = tangentY * tangentialSpeed * 1.15 - 65;
    state.lastRelease = {
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      timer: 1.6,
    };
    statusText.textContent = `Released tangentially (vx: ${Math.round(player.vx)}, vy: ${Math.round(player.vy)})`;
    player.attachedId = null;
  }

  // Unified action handlers mapped identically from keyboard and pointer
  function startSwingAction() {
    if (state.grabbing) return;
    state.grabbing = true;
    tryGrab();
  }

  function endSwingAction() {
    if (!state.grabbing) return;
    state.grabbing = false;
    releaseGrab();
  }

  function clearHeldInputs() {
    state.keys.left = false;
    state.keys.right = false;
    if (state.grabbing) {
      endSwingAction();
    }
  }

  // Exposed for quick parity verification between keyboard and pointer actions
  window.pendulumActions = {
    start: startSwingAction,
    end: endSwingAction,
    clear: clearHeldInputs,
  };

  // Pointer Events (mapped through logical canvas coordinates -> unified action)
  canvas.addEventListener("pointermove", (e) => {
    const pt = toLogicalPoint(e.clientX, e.clientY);
    state.pointer.x = pt.x;
    state.pointer.y = pt.y;
    state.pointer.active = true;
    coordReadout.textContent = `Pointer: ${Math.round(pt.x)}, ${Math.round(pt.y)}`;
  });

  canvas.addEventListener("pointerleave", () => {
    state.pointer.active = false;
    coordReadout.textContent = "Pointer: —";
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const pt = toLogicalPoint(e.clientX, e.clientY);
    state.pointer.x = pt.x;
    state.pointer.y = pt.y;
    startSwingAction();
  });

  window.addEventListener("pointerup", () => {
    endSwingAction();
  });

  window.addEventListener("pointercancel", clearHeldInputs);

  // Keyboard Events (mapped to the exact same unified action)
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) {
        startSwingAction();
      }
    } else if (e.code === "KeyA" || e.code === "ArrowLeft") {
      state.keys.left = true;
    } else if (e.code === "KeyD" || e.code === "ArrowRight") {
      state.keys.right = true;
    } else if (e.code === "KeyR") {
      resetRun();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") {
      endSwingAction();
    } else if (e.code === "KeyA" || e.code === "ArrowLeft") {
      state.keys.left = false;
    } else if (e.code === "KeyD" || e.code === "ArrowRight") {
      state.keys.right = false;
    }
  });

  // Clear all held input when window loses focus or tab is hidden
  window.addEventListener("blur", clearHeldInputs);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearHeldInputs();
  });

  // --- Simulation Update ---
  function update(dt) {
    state.time += dt;

    // Update ambient dust motes
    for (const m of dustMotes) {
      m.y -= m.speed * dt;
      if (m.y < 0) {
        m.y = LOGICAL_HEIGHT - 80;
        m.x = (m.x + 91) % LOGICAL_WIDTH;
      }
    }

    // Update pendulums
    for (const p of pendulums) {
      if (player.attachedId === p.id) {
        let pump = 0;
        if (state.keys.left) pump -= 2.4;
        if (state.keys.right) pump += 2.4;
        const accel = -SWING_GRAVITY * Math.sin(p.angle) + pump;
        p.angularVel += accel * dt;
        p.angularVel *= 0.996;
        p.angle += p.angularVel * dt;
        p.angle = Math.max(-1.25, Math.min(1.25, p.angle));

        const bob = getBobPos(p);
        player.x = bob.x;
        player.y = bob.y;
      } else {
        // Gentle autonomous sway so the scene always feels alive
        const target = Math.sin(state.time * p.swaySpeed + p.phase) * p.swayBase;
        p.angle += (target - p.angle) * Math.min(1, dt * 2.2);
      }
    }

    if (state.lastRelease) {
      state.lastRelease.timer -= dt;
      if (state.lastRelease.timer <= 0) state.lastRelease = null;
    }

    if (player.won) return;

    // Track elapsed training time (no countdown / no pressure; freezes on completion)
    state.elapsedTime += dt;

    // Update free-flying player
    if (player.attachedId === null) {
      if (state.keys.left) player.vx -= 280 * dt;
      if (state.keys.right) player.vx += 280 * dt;

      player.vy += GRAVITY * dt;
      player.vx *= player.onGround ? 0.88 : 0.995;

      const prevY = player.y;
      player.x += player.vx * dt;
      player.y += player.vy * dt;

      // Horizontal bounds
      if (player.x < player.r) {
        player.x = player.r;
        player.vx = Math.abs(player.vx) * 0.4;
      } else if (player.x > LOGICAL_WIDTH - player.r) {
        player.x = LOGICAL_WIDTH - player.r;
        player.vx = -Math.abs(player.vx) * 0.4;
      }

      // Platform top collisions
      const wasOnGround = player.onGround;
      player.onGround = false;
      for (const plat of platforms) {
        const withinX = player.x + player.r > plat.x && player.x - player.r < plat.x + plat.w;
        if (withinX && player.vy >= 0 && prevY + player.r <= plat.y + 10 && player.y + player.r >= plat.y) {
          player.y = plat.y - player.r;
          player.vy = 0;
          player.onGround = true;

          // Visible feedback when landing near the exit ledge
          if (!wasOnGround && plat.label === "EXIT" && !player.won) {
            statusText.textContent = "Landed on the exit ledge! Move right into the glowing gate.";
          }
        }
      }

      // Soft respawn if player falls below playfield (no penalty / no timer)
      if (player.y > LOGICAL_HEIGHT + 40) {
        const nearExitFail = player.x > 640;
        player.x = player.reset.x;
        player.y = player.reset.y;
        player.vx = 0;
        player.vy = 0;
        player.onGround = true;
        player.state = "idle";
        statusText.textContent = nearExitFail
          ? "Missed just short of the exit — release a bit higher on the swing!"
          : "Safe reset — try swinging from the glowing amber pendulum!";
      }
    }

    // Check exit gate using exact sprite bounds (circle-vs-rect) and prevent double credit
    if (!player.won && circleIntersectsRect(player.x, player.y, player.r, exitGate)) {
      player.won = true;
      player.state = "completed";
      exitGate.state = "completed";
      player.attachedId = null;
      statusText.textContent = `Exit reached! Pendulums swung: ${state.objectiveSwings}/${pendulums.length}. Press Retry (or R) to replay.`;
    } else if (
      Math.hypot(player.x - (exitGate.x + exitGate.w / 2), player.y - (exitGate.y + exitGate.h / 2)) < 115
    ) {
      exitGate.state = "selected";
    } else {
      exitGate.state = "idle";
    }

    player.position.x = player.x;
    player.position.y = player.y;

    // Trail
    player.trail.push({ x: player.x, y: player.y });
    if (player.trail.length > 14) player.trail.shift();
  }

  // --- Rendering (High-contrast separation between background & usable objects) ---
  function drawBackground() {
    // Muted low-contrast cavernous gradient
    const bg = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    bg.addColorStop(0, "#0b101b");
    bg.addColorStop(0.6, "#111827");
    bg.addColorStop(1, "#090d16");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Distant architectural arches (low contrast, non-interactive)
    ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
    ctx.lineWidth = 2;
    for (let x = 80; x < LOGICAL_WIDTH; x += 200) {
      ctx.beginPath();
      ctx.arc(x, 260, 88, Math.PI, 0);
      ctx.lineTo(x + 88, LOGICAL_HEIGHT);
      ctx.moveTo(x - 88, 260);
      ctx.lineTo(x - 88, LOGICAL_HEIGHT);
      ctx.stroke();
    }

    // Subtle ceiling beam
    ctx.fillStyle = "#161e2e";
    ctx.fillRect(0, 0, LOGICAL_WIDTH, 42);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.beginPath();
    ctx.moveTo(0, 42);
    ctx.lineTo(LOGICAL_WIDTH, 42);
    ctx.stroke();

    // Soft dust motes
    ctx.fillStyle = "rgba(203, 213, 225, 0.12)";
    for (const m of dustMotes) {
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlatforms() {
    for (const plat of platforms) {
      // Main body
      ctx.fillStyle = "#263246";
      ctx.fillRect(plat.x, plat.y, plat.w, plat.h);

      // High-contrast top rim so walkable surface reads clearly
      ctx.fillStyle = "#64748b";
      ctx.fillRect(plat.x, plat.y, plat.w, 6);

      ctx.strokeStyle = "rgba(226, 232, 240, 0.22)";
      ctx.lineWidth = 1;
      ctx.strokeRect(plat.x + 0.5, plat.y + 0.5, plat.w - 1, plat.h - 1);

      if (plat.label) {
        ctx.fillStyle = "rgba(226, 232, 240, 0.55)";
        ctx.font = "700 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(plat.label, plat.x + plat.w / 2, plat.y + 28);
      }
    }
  }

  function drawInactiveHazards() {
    // Deliberately muted, powered-down hazards for later levels
    for (const h of inactiveHazards) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.fillStyle = "rgba(51, 65, 85, 0.45)";
      ctx.strokeStyle = "rgba(100, 116, 139, 0.35)";
      ctx.lineWidth = 1.5;

      const teeth = 8;
      ctx.beginPath();
      for (let i = 0; i < teeth * 2; i++) {
        const rad = i % 2 === 0 ? h.r : h.r * 0.62;
        const a = (i / (teeth * 2)) * Math.PI * 2;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "rgba(148, 163, 184, 0.4)";
      ctx.font = "600 9px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(h.label, 0, -h.r - 7);
      ctx.restore();
    }
  }

  function drawExitGate() {
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 3.2);
    const { x, y, w, h } = exitGate;
    const isCompleted = exitGate.state === "completed";
    const isSelected = exitGate.state === "selected";

    // Outer glow varies by state (idle, selected, completed)
    const glowColor = isCompleted ? "52, 211, 153" : isSelected ? "110, 231, 183" : "16, 185, 129";
    const glowAlpha = isCompleted ? 0.55 : isSelected ? 0.44 : 0.28 + pulse * 0.14;
    const glow = ctx.createRadialGradient(x + w / 2, y + h / 2, 10, x + w / 2, y + h / 2, isSelected || isCompleted ? 80 : 66);
    glow.addColorStop(0, `rgba(${glowColor}, ${glowAlpha})`);
    glow.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 50, y - 50, w + 100, h + 100);

    // Portal frame
    ctx.fillStyle = isCompleted ? "#047857" : "#064e3b";
    ctx.strokeStyle = isCompleted ? "#a7f3d0" : isSelected ? "#6ee7b7" : "#34d399";
    ctx.lineWidth = isCompleted ? 4 : isSelected ? 3.5 : 3;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, [28, 28, 4, 4]);
    ctx.fill();
    ctx.stroke();

    // Inner bright core
    ctx.fillStyle = isCompleted
      ? "rgba(209, 250, 229, 0.7)"
      : `rgba(110, 231, 183, ${isSelected ? 0.55 : 0.35 + pulse * 0.22})`;
    ctx.beginPath();
    ctx.roundRect(x + 9, y + 10, w - 18, h - 14, [20, 20, 2, 2]);
    ctx.fill();
  }

  function drawPendulums() {
    const candidate = player.attachedId === null ? findGrabbablePendulum() : null;

    for (const p of pendulums) {
      const bob = getBobPos(p);
      const isSelected = p.state === "selected" || player.attachedId === p.id;
      const isCompleted = p.state === "completed";
      const isInRange = candidate && candidate.id === p.id;

      // Subtle grab range ring when player is near
      if (isInRange && !isSelected) {
        ctx.strokeStyle = "rgba(245, 158, 11, 0.45)";
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(bob.x, bob.y, 34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Mount bracket at ceiling
      ctx.fillStyle = "#334155";
      ctx.fillRect(p.anchorX - 18, 36, 36, 14);

      // Anchor pivot
      ctx.fillStyle = isCompleted ? "#6ee7b7" : "#f8fafc";
      ctx.beginPath();
      ctx.arc(p.anchorX, p.anchorY, 6, 0, Math.PI * 2);
      ctx.fill();

      // Pendulum cable (distinct color per state: idle=amber, selected=bright yellow, completed=emerald)
      ctx.strokeStyle = isSelected ? "#fde047" : isCompleted ? "#34d399" : "#f59e0b";
      ctx.lineWidth = isSelected ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(p.anchorX, p.anchorY);
      ctx.lineTo(bob.x, bob.y);
      ctx.stroke();

      // Pendulum bob glow
      const glowRGB = isSelected ? "254, 240, 138" : isCompleted ? "52, 211, 153" : "251, 191, 36";
      const bobGlow = ctx.createRadialGradient(bob.x, bob.y, 4, bob.x, bob.y, isSelected ? 40 : 32);
      bobGlow.addColorStop(0, `rgba(${glowRGB}, ${isSelected ? 0.65 : 0.45})`);
      bobGlow.addColorStop(1, `rgba(${glowRGB}, 0)`);
      ctx.fillStyle = bobGlow;
      ctx.beginPath();
      ctx.arc(bob.x, bob.y, isSelected ? 40 : 32, 0, Math.PI * 2);
      ctx.fill();

      // Pendulum bob
      ctx.fillStyle = isSelected ? "#fef08a" : isCompleted ? "#10b981" : "#fbbf24";
      ctx.strokeStyle = isSelected ? "#ffffff" : isCompleted ? "#d1fae5" : "#fffbeb";
      ctx.lineWidth = isSelected ? 3 : 2;
      ctx.beginPath();
      ctx.arc(bob.x, bob.y, p.bobRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  function drawFirstInteractionHint() {
    if (!state.firstHintVisible) return;
    const p = pendulums[0];
    const bob = getBobPos(p);
    const label = "Hold Click / Space to swing";
    const bx = bob.x;
    const by = bob.y - 42;

    ctx.font = "600 12px system-ui, sans-serif";
    const w = ctx.measureText(label).width + 20;
    const h = 26;

    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx - w / 2, by - h / 2, w, h, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fef3c7";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, bx, by);
    ctx.textBaseline = "alphabetic";
  }

  function drawPlayer() {
    // Motion trail
    for (let i = 0; i < player.trail.length; i++) {
      const t = player.trail[i];
      const alpha = (i / player.trail.length) * 0.35;
      ctx.fillStyle = `rgba(56, 189, 248, ${alpha})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y, player.r * (0.4 + (i / player.trail.length) * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }

    // Tether line when attached
    if (player.attachedId !== null) {
      const p = pendulums[player.attachedId];
      const bob = getBobPos(p);
      ctx.strokeStyle = "#7dd3fc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(player.x, player.y);
      ctx.lineTo(bob.x, bob.y);
      ctx.stroke();
    }

    // Player body (high-contrast cyan)
    ctx.fillStyle = player.won ? "#34d399" : "#38bdf8";
    ctx.strokeStyle = "#f0f9ff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  function drawWinOverlay() {
    if (!player.won) return;
    ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    ctx.fillStyle = "#ecfdf5";
    ctx.font = "700 32px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Exit Reached!", LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 - 12);

    ctx.fillStyle = "#a7f3d0";
    ctx.font = "500 15px system-ui, sans-serif";
    ctx.fillText("Press Retry or R to replay the training layout.", LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 + 22);
  }

  function drawReleaseVector() {
    if (!state.lastRelease) return;
    const { x, y, vx, vy, timer } = state.lastRelease;
    const alpha = Math.min(1, timer / 1.6);
    const scale = 0.16;
    const ex = x + vx * scale;
    const ey = y + vy * scale;

    ctx.save();
    ctx.strokeStyle = `rgba(125, 211, 252, ${alpha * 0.9})`;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = `rgba(125, 211, 252, ${alpha})`;
    ctx.beginPath();
    ctx.arc(ex, ey, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawCompactHud() {
    const x = 18;
    const y = 52;
    const w = 236;
    const h = 44;
    const progressRatio = Math.min(1, state.objectiveSwings / pendulums.length);

    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
    ctx.strokeStyle = player.won ? "#34d399" : "rgba(148, 163, 184, 0.28)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    // Label row: Swings progress & frozen-on-win elapsed time
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 12px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`LVL 1  •  Swings: ${state.objectiveSwings}/${pendulums.length}`, x + 12, y + 18);

    ctx.fillStyle = player.won ? "#6ee7b7" : "#94a3b8";
    ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "right";
    const timeLabel = `${state.elapsedTime.toFixed(1)}s`;
    ctx.fillText(player.won ? `${timeLabel} ✓` : timeLabel, x + w - 12, y + 18);

    // Progress bar
    const barX = x + 12;
    const barY = y + 28;
    const barW = w - 24;
    const barH = 6;
    ctx.fillStyle = "rgba(51, 65, 85, 0.8)";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 3);
    ctx.fill();

    ctx.fillStyle = player.won ? "#34d399" : "#38bdf8";
    ctx.beginPath();
    ctx.roundRect(barX, barY, Math.max(player.won ? barW : 0, barW * (player.won ? 1 : progressRatio)), barH, 3);
    ctx.fill();
    ctx.restore();
  }

  function render() {
    drawBackground();
    drawInactiveHazards();
    drawPlatforms();
    drawExitGate();
    drawPendulums();
    drawReleaseVector();
    drawPlayer();
    drawFirstInteractionHint();
    drawCompactHud();
    drawWinOverlay();
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.033, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
