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
  const platforms = [
    // Start ledge
    { x: 24, y: 392, w: 185, h: 148, label: "START" },
    // Small safe rest pillar between pendulum 1 and 2
    { x: 430, y: 420, w: 100, h: 120, label: "" },
    // Exit ledge
    { x: 750, y: 356, w: 186, h: 184, label: "EXIT" },
  ];

  // Usable high-contrast pendulums
  const pendulums = [
    {
      id: 0,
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
    firstHintVisible: true,
    grabbing: false,
    pointer: { x: LOGICAL_WIDTH / 2, y: LOGICAL_HEIGHT / 2, active: false },
    keys: { left: false, right: false },
  };

  const GRAVITY = 880;
  const SWING_GRAVITY = 2.6;

  function resetRun() {
    player.x = 112;
    player.y = 374;
    player.vx = 0;
    player.vy = 0;
    player.attachedId = null;
    player.onGround = true;
    player.won = false;
    player.trail = [];
    state.grabbing = false;
    state.firstHintVisible = true;
    statusText.textContent = "Reach the glowing exit gate. No time limit.";
    pendulums.forEach((p, idx) => {
      p.angle = idx === 0 ? -0.45 : 0.35;
      p.angularVel = 0;
    });
  }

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

  function tryGrab() {
    if (player.won) return;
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
    const bob = getBobPos(p);
    // Transfer player momentum into pendulum angular velocity
    const tangentX = Math.cos(p.angle);
    const tangentY = -Math.sin(p.angle);
    const tangentialSpeed = player.vx * tangentX + player.vy * tangentY;
    p.angularVel = Math.max(-2.6, Math.min(2.6, tangentialSpeed / p.length + 0.35));
    player.x = bob.x;
    player.y = bob.y;

    // Remove the first interaction hint after a successful grab
    if (p.id === 0 && state.firstHintVisible) {
      state.firstHintVisible = false;
      statusText.textContent = "Nice! Release at the peak of the swing to glide toward the exit.";
    }
  }

  function releaseGrab() {
    if (player.attachedId === null) return;
    const p = pendulums[player.attachedId];
    const tangentX = Math.cos(p.angle);
    const tangentY = -Math.sin(p.angle);
    const speed = p.angularVel * p.length;
    player.vx = tangentX * speed * 1.18 + 30;
    player.vy = tangentY * speed * 1.18 - 110;
    player.attachedId = null;
  }

  // Pointer Events (mapped through logical canvas coordinates)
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
    state.grabbing = true;
    tryGrab();
  });

  window.addEventListener("pointerup", () => {
    if (state.grabbing) {
      state.grabbing = false;
      releaseGrab();
    }
  });

  // Keyboard Events
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat && !state.grabbing) {
        state.grabbing = true;
        tryGrab();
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
      state.grabbing = false;
      releaseGrab();
    } else if (e.code === "KeyA" || e.code === "ArrowLeft") {
      state.keys.left = false;
    } else if (e.code === "KeyD" || e.code === "ArrowRight") {
      state.keys.right = false;
    }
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

    if (player.won) return;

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
      player.onGround = false;
      for (const plat of platforms) {
        const withinX = player.x + player.r > plat.x && player.x - player.r < plat.x + plat.w;
        if (withinX && player.vy >= 0 && prevY + player.r <= plat.y + 10 && player.y + player.r >= plat.y) {
          player.y = plat.y - player.r;
          player.vy = 0;
          player.onGround = true;
        }
      }

      // Soft respawn if player falls below playfield (no penalty / no timer)
      if (player.y > LOGICAL_HEIGHT + 40) {
        player.x = 112;
        player.y = 374;
        player.vx = 0;
        player.vy = 0;
        player.onGround = true;
        statusText.textContent = "Safe reset — try swinging from the glowing amber pendulum!";
      }
    }

    // Check exit gate
    if (
      player.x > exitGate.x - 10 &&
      player.x < exitGate.x + exitGate.w + 10 &&
      player.y > exitGate.y - 8 &&
      player.y < exitGate.y + exitGate.h + 10
    ) {
      player.won = true;
      player.attachedId = null;
      statusText.textContent = "Training complete! Press Retry (or R) to swing again.";
    }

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

    // Outer glow
    const glow = ctx.createRadialGradient(x + w / 2, y + h / 2, 10, x + w / 2, y + h / 2, 68);
    glow.addColorStop(0, `rgba(16, 185, 129, ${0.32 + pulse * 0.16})`);
    glow.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 45, y - 45, w + 90, h + 90);

    // Portal frame
    ctx.fillStyle = "#064e3b";
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, [28, 28, 4, 4]);
    ctx.fill();
    ctx.stroke();

    // Inner bright core
    ctx.fillStyle = `rgba(110, 231, 183, ${0.35 + pulse * 0.25})`;
    ctx.beginPath();
    ctx.roundRect(x + 9, y + 10, w - 18, h - 14, [20, 20, 2, 2]);
    ctx.fill();
  }

  function drawPendulums() {
    const candidate = player.attachedId === null ? findGrabbablePendulum() : null;

    for (const p of pendulums) {
      const bob = getBobPos(p);
      const isAttached = player.attachedId === p.id;
      const isInRange = candidate && candidate.id === p.id;

      // Subtle grab range ring when player is near
      if (isInRange && !isAttached) {
        ctx.strokeStyle = "rgba(245, 158, 11, 0.35)";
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
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.arc(p.anchorX, p.anchorY, 6, 0, Math.PI * 2);
      ctx.fill();

      // Pendulum cable (bright high-contrast gold)
      ctx.strokeStyle = isAttached ? "#fde047" : "#f59e0b";
      ctx.lineWidth = isAttached ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(p.anchorX, p.anchorY);
      ctx.lineTo(bob.x, bob.y);
      ctx.stroke();

      // Pendulum bob glow
      const bobGlow = ctx.createRadialGradient(bob.x, bob.y, 4, bob.x, bob.y, 34);
      bobGlow.addColorStop(0, "rgba(251, 191, 36, 0.55)");
      bobGlow.addColorStop(1, "rgba(251, 191, 36, 0)");
      ctx.fillStyle = bobGlow;
      ctx.beginPath();
      ctx.arc(bob.x, bob.y, 34, 0, Math.PI * 2);
      ctx.fill();

      // Pendulum bob
      ctx.fillStyle = isAttached ? "#fef08a" : "#fbbf24";
      ctx.strokeStyle = "#fffbeb";
      ctx.lineWidth = 2;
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

  function render() {
    drawBackground();
    drawInactiveHazards();
    drawPlatforms();
    drawExitGate();
    drawPendulums();
    drawPlayer();
    drawFirstInteractionHint();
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
